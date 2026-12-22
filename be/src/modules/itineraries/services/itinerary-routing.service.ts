import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConfigService } from '@nestjs/config';
import type { Cache } from 'cache-manager';
import {
  hashCacheKey,
  safeCacheGet,
  safeCacheSet,
} from '../../../common/cache/cache-helpers';
import type { RoutePreviewRequest } from '../dtos/requests/route-preview.request';
import {
  MapboxDirectionsClient,
  type MapboxDirectionsResult,
} from '../integrations/mapbox-directions.client';
import {
  computeDayRoutingSignature,
  type ItineraryRoutingDaySummary,
  type ItineraryRoutingSummary,
} from '../types/itinerary-routing-summary';

const DEFAULT_ROUTE_CACHE_TTL_MS = 86_400_000;

@Injectable()
export class ItineraryRoutingService {
  private readonly logger = new Logger(ItineraryRoutingService.name);

  constructor(
    private readonly mapbox: MapboxDirectionsClient,
    @Optional() @Inject(CACHE_MANAGER) private readonly cache?: Cache,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private get routeCacheTtlMs(): number {
    return (
      this.config?.get<number>('ROUTE_CACHE_TTL_MS') ??
      DEFAULT_ROUTE_CACHE_TTL_MS
    );
  }

  async calculatePreview(
    input: RoutePreviewRequest,
  ): Promise<ItineraryRoutingSummary> {
    const profile = input.profile ?? 'driving';
    const results: ItineraryRoutingDaySummary[] = [];

    // Bounded concurrency of 2 to keep Mapbox rate limits safe while staying fast
    const concurrency = 2;
    const queue = [...input.days];
    const outputs = new Map<string, ItineraryRoutingDaySummary>();

    const worker = async () => {
      for (;;) {
        const day = queue.shift();
        if (!day) break;
        const orderedStops = [...day.stops].sort(
          (a, b) => a.stopOrder - b.stopOrder,
        );
        const signature = computeDayRoutingSignature(profile, orderedStops);

        if (orderedStops.length < 2) {
          outputs.set(day.date, {
            date: day.date,
            profile,
            source: 'mapbox_directions',
            signature,
            stopCount: orderedStops.length,
            totalDistanceKm: 0,
            totalTravelMinutes: 0,
            legs: [],
            returnLeg: null,
            geometry: null,
            warnings: [],
          });
          continue;
        }

        const cacheKey = `route:mapbox:v1:${hashCacheKey(signature)}`;
        let route = await safeCacheGet<MapboxDirectionsResult>(
          this.cache,
          cacheKey,
          this.logger,
        );
        if (!route) {
          route = await this.mapbox.getRoute(profile, orderedStops);
          await safeCacheSet(
            this.cache,
            cacheKey,
            route,
            this.routeCacheTtlMs,
            this.logger,
          );
        }

        outputs.set(day.date, {
          date: day.date,
          profile,
          source: 'mapbox_directions',
          signature,
          stopCount: orderedStops.length,
          totalDistanceKm: route.totalDistanceKm,
          totalTravelMinutes: route.totalTravelMinutes,
          legs: route.legs,
          returnLeg: null,
          geometry: route.geometry,
          warnings: [],
        });
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, input.days.length) }, () =>
        worker(),
      ),
    );

    for (const day of input.days) {
      const summary = outputs.get(day.date);
      if (summary) results.push(summary);
    }

    const totalDistanceKm =
      Math.round(
        results.reduce((sum, item) => sum + (item.totalDistanceKm ?? 0), 0) *
          100,
      ) / 100;
    const totalTravelMinutes =
      Math.round(
        results.reduce((sum, item) => sum + (item.totalTravelMinutes ?? 0), 0) *
          10,
      ) / 10;

    return {
      version: 1,
      defaultProfile: profile,
      calculatedAt: new Date().toISOString(),
      totalDistanceKm,
      totalTravelMinutes,
      days: results,
    };
  }
}
