import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConfigService } from '@nestjs/config';
import type { Cache } from 'cache-manager';
import {
  hashCacheKey,
  safeCacheGet,
  safeCacheSet,
} from '../../../common/cache/cache-helpers';
import {
  MapboxDirectionsClient,
  type MapboxDirectionsResult,
} from '../../../common/integrations/mapbox-directions.client';
import type { PlaceDistanceRequest } from '../dtos/requests/place-distance.request';
import type { PlaceDistanceResponse } from '../dtos/responses/place-distance.response';
import { PlacesService } from './places.service';

const DEFAULT_ROUTE_CACHE_TTL_MS = 86_400_000;

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadiusKm * c * 100) / 100;
}

@Injectable()
export class PlaceDistanceService {
  private readonly logger = new Logger(PlaceDistanceService.name);

  constructor(
    private readonly placesService: PlacesService,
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

  async calculateFromPoint(
    placeId: string,
    query: PlaceDistanceRequest,
  ): Promise<PlaceDistanceResponse> {
    const place = await this.placesService.findById(placeId);
    if (place.latitude === null || place.longitude === null) {
      throw new BadRequestException('Địa điểm này chưa có tọa độ bản đồ.');
    }
    const targetLat = place.latitude;
    const targetLng = place.longitude;
    const profile = query.profile ?? 'driving';
    const straightLineKm = haversineKm(
      query.lat,
      query.lng,
      targetLat,
      targetLng,
    );

    // Round origin to ~110m grid strictly for cache key reuse without storing exact user GPS.
    const cacheSig = `${profile}|${query.lat.toFixed(3)},${query.lng.toFixed(3)}|${targetLat.toFixed(5)},${targetLng.toFixed(5)}`;
    const cacheKey = `route:poi:v1:${hashCacheKey(cacheSig)}`;

    const cached = await safeCacheGet<MapboxDirectionsResult>(
      this.cache,
      cacheKey,
      this.logger,
    );
    if (cached) {
      return {
        placeId: place.id,
        straightLineKm,
        routeDistanceKm: cached.totalDistanceKm,
        travelMinutes: cached.totalTravelMinutes,
        profile,
        source: 'mapbox_directions',
        geometry: cached.geometry,
      };
    }

    try {
      const route = await this.mapbox.getRoute(profile, [
        { stopOrder: 1, latitude: query.lat, longitude: query.lng },
        { stopOrder: 2, latitude: targetLat, longitude: targetLng },
      ]);
      await safeCacheSet(
        this.cache,
        cacheKey,
        route,
        this.routeCacheTtlMs,
        this.logger,
      );
      return {
        placeId: place.id,
        straightLineKm,
        routeDistanceKm: route.totalDistanceKm,
        travelMinutes: route.totalTravelMinutes,
        profile,
        source: 'mapbox_directions',
        geometry: route.geometry,
      };
    } catch (error) {
      this.logger.warn(
        `Falling back to haversine distance for place ${place.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        placeId: place.id,
        straightLineKm,
        routeDistanceKm: null,
        travelMinutes: null,
        profile,
        source: 'haversine',
        geometry: null,
      };
    }
  }
}
