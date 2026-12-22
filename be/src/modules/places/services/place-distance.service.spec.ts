import type { MapboxDirectionsClient } from '../../../common/integrations/mapbox-directions.client';
import { PlaceEntity } from '../entities/place.entity';
import { PlaceDistanceService } from './place-distance.service';
import type { PlacesService } from './places.service';

describe('PlaceDistanceService', () => {
  const targetPlace = Object.assign(new PlaceEntity(), {
    id: '11111111-1111-4111-8111-111111111111',
    latitude: 16.061,
    longitude: 108.227,
  });

  it('caches Mapbox distance results using a rounded origin grid key', async () => {
    const store = new Map<string, unknown>();
    const cache = {
      get: jest.fn(async (key: string) => store.get(key)),
      set: jest.fn(async (key: string, value: unknown) => {
        store.set(key, value);
      }),
    };
    const placesService = { findById: jest.fn().mockResolvedValue(targetPlace) };
    const getRoute = jest.fn().mockResolvedValue({
      totalDistanceKm: 3.4,
      totalTravelMinutes: 9.5,
      legs: [],
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [108.21, 16.05],
          [108.227, 16.061],
        ] as [number, number][],
      },
    });
    const service = new PlaceDistanceService(
      placesService as unknown as PlacesService,
      { getRoute } as unknown as MapboxDirectionsClient,
      cache as unknown as ConstructorParameters<typeof PlaceDistanceService>[2],
    );

    const first = await service.calculateFromPoint(targetPlace.id, {
      lat: 16.0501,
      lng: 108.2102,
      profile: 'driving',
    });
    const second = await service.calculateFromPoint(targetPlace.id, {
      lat: 16.0504,
      lng: 108.2104,
      profile: 'driving',
    });

    expect(first.source).toBe('mapbox_directions');
    expect(first.routeDistanceKm).toBe(3.4);
    expect(second.routeDistanceKm).toBe(3.4);
    expect(getRoute).toHaveBeenCalledTimes(1);
  });

  it('falls back to haversine distance when Mapbox fails', async () => {
    const placesService = { findById: jest.fn().mockResolvedValue(targetPlace) };
    const getRoute = jest.fn().mockRejectedValue(new Error('mapbox unavailable'));
    const service = new PlaceDistanceService(
      placesService as unknown as PlacesService,
      { getRoute } as unknown as MapboxDirectionsClient,
    );

    const result = await service.calculateFromPoint(targetPlace.id, {
      lat: 16.05,
      lng: 108.21,
      profile: 'driving',
    });

    expect(result.source).toBe('haversine');
    expect(result.routeDistanceKm).toBeNull();
    expect(result.straightLineKm).toBeGreaterThan(1);
    expect(result.geometry).toBeNull();
  });
});
