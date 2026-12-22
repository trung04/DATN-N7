import {
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PlatformSettingsService } from '../../modules/platform-settings/platform-settings.service';
import type {
  ItineraryRoutingGeometry,
  ItineraryRoutingLeg,
  RoutingProfile,
} from '../../modules/itineraries/types/itinerary-routing-summary';

const MAPBOX_ORIGIN = 'https://api.mapbox.com';
const DIRECTIONS_TIMEOUT_MS = 10_000;
const MAX_COORDINATES_PER_DAY = 500;

export interface MapboxDirectionsResult {
  totalDistanceKm: number;
  totalTravelMinutes: number;
  legs: ItineraryRoutingLeg[];
  geometry: ItineraryRoutingGeometry | null;
}

interface RawMapboxRoute {
  distance?: number;
  duration?: number;
  legs?: Array<{ distance?: number; duration?: number }>;
  geometry?: { type?: string; coordinates?: unknown };
}

interface RawMapboxDirectionsResponse {
  code?: string;
  routes?: RawMapboxRoute[];
}

function downsampleCoordinates(
  coords: [number, number][],
  maxPoints: number,
): [number, number][] {
  if (coords.length <= maxPoints) return coords;
  const result: [number, number][] = [];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints - 1; i++) {
    result.push(coords[Math.round(i * step)]!);
  }
  result.push(coords[coords.length - 1]!);
  return result;
}

@Injectable()
export class MapboxDirectionsClient {
  private readonly logger = new Logger(MapboxDirectionsClient.name);

  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly settings?: PlatformSettingsService,
  ) {}

  private getAccessToken(): string {
    const token =
      this.settings?.publicMapToken()?.trim() ||
      this.config.get<string>('MAPBOX_PUBLIC_TOKEN')?.trim() ||
      this.config.get<string>('MAPBOX_ACCESS_TOKEN')?.trim() ||
      this.config.get<string>('VITE_MAPBOX_ACCESS_TOKEN')?.trim() ||
      '';
    if (!token) {
      throw new ServiceUnavailableException(
        'Dịch vụ tính đường đi (Mapbox) chưa được cấu hình trên máy chủ.',
      );
    }
    return token;
  }

  async getRoute(
    profile: RoutingProfile,
    orderedStops: Array<{
      stopOrder: number;
      latitude: number;
      longitude: number;
    }>,
  ): Promise<MapboxDirectionsResult> {
    if (orderedStops.length < 2) {
      return {
        totalDistanceKm: 0,
        totalTravelMinutes: 0,
        legs: [],
        geometry: null,
      };
    }

    const token = this.getAccessToken();
    const coordStr = orderedStops
      .map((s) => `${s.longitude.toFixed(6)},${s.latitude.toFixed(6)}`)
      .join(';');
    const url = new URL(
      `/directions/v5/mapbox/${profile}/${coordStr}`,
      MAPBOX_ORIGIN,
    );
    url.searchParams.set('geometries', 'geojson');
    url.searchParams.set('overview', 'simplified');
    url.searchParams.set('steps', 'false');
    url.searchParams.set('access_token', token);

    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      const signal = AbortSignal.timeout(DIRECTIONS_TIMEOUT_MS);
      try {
        const response = await fetch(url, {
          method: 'GET',
          redirect: 'error',
          signal,
        });
        if (response.status === 429 || response.status >= 500) {
          await response.body?.cancel();
          lastError = new Error(`Mapbox HTTP ${response.status}`);
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 350));
            continue;
          }
          throw new ServiceUnavailableException(
            'Dịch vụ tính đường đi đang bận. Bạn thử lại sau ít phút nhé.',
          );
        }
        if (!response.ok) {
          await response.body?.cancel();
          this.logger.warn(
            `Mapbox Directions rejected request: HTTP ${response.status}`,
          );
          throw new ServiceUnavailableException(
            'Không thể tính đường đi qua Mapbox lúc này.',
          );
        }

        const payload = (await response.json()) as RawMapboxDirectionsResponse;
        const route = payload.routes?.[0];
        if (payload.code !== 'Ok' || !route) {
          throw new ServiceUnavailableException(
            'Không tìm được tuyến đường hợp lệ giữa các điểm trong ngày.',
          );
        }

        const legs: ItineraryRoutingLeg[] = (route.legs ?? []).map(
          (leg, idx) => {
            const fromStop = orderedStops[idx];
            const toStop = orderedStops[idx + 1];
            return {
              fromOrder: fromStop?.stopOrder ?? idx + 1,
              toOrder: toStop?.stopOrder ?? idx + 2,
              distanceKm:
                Math.round(((leg.distance ?? 0) / 1000) * 100) / 100,
              durationMinutes:
                Math.round(((leg.duration ?? 0) / 60) * 10) / 10,
            };
          },
        );

        let geometry: ItineraryRoutingGeometry | null = null;
        if (
          route.geometry?.type === 'LineString' &&
          Array.isArray(route.geometry.coordinates)
        ) {
          const validCoords: [number, number][] = [];
          for (const rawCoord of route.geometry.coordinates) {
            if (
              Array.isArray(rawCoord) &&
              rawCoord.length >= 2 &&
              typeof rawCoord[0] === 'number' &&
              typeof rawCoord[1] === 'number' &&
              Number.isFinite(rawCoord[0]) &&
              Number.isFinite(rawCoord[1])
            ) {
              validCoords.push([
                Math.round(rawCoord[0] * 1e5) / 1e5,
                Math.round(rawCoord[1] * 1e5) / 1e5,
              ]);
            }
          }
          if (validCoords.length >= 2) {
            geometry = {
              type: 'LineString',
              coordinates: downsampleCoordinates(
                validCoords,
                MAX_COORDINATES_PER_DAY,
              ),
            };
          }
        }

        return {
          totalDistanceKm:
            Math.round(((route.distance ?? 0) / 1000) * 100) / 100,
          totalTravelMinutes:
            Math.round(((route.duration ?? 0) / 60) * 10) / 10,
          legs,
          geometry,
        };
      } catch (error) {
        if (error instanceof ServiceUnavailableException) throw error;
        lastError = error;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 350));
          continue;
        }
      }
    }

    this.logger.warn(
      `Mapbox Directions failed after retry: ${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`,
    );
    throw new ServiceUnavailableException(
      'Không thể kết nối dịch vụ tính đường đi lúc này.',
    );
  }
}
