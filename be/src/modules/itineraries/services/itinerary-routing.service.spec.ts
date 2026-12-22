import { BadRequestException } from '@nestjs/common';
import type { MapboxDirectionsClient } from '../integrations/mapbox-directions.client';
import {
  computeDayRoutingSignature,
  validateAndNormalizeRoutingSummary,
} from '../types/itinerary-routing-summary';
import { ItineraryRoutingService } from './itinerary-routing.service';

describe('ItineraryRoutingService & routing_summary contract', () => {
  it('computes deterministic day signatures independent of stop IDs and sensitive to reorder', () => {
    const sigA = computeDayRoutingSignature('driving', [
      { stopOrder: 2, latitude: 16.061001, longitude: 108.227002 },
      { stopOrder: 1, latitude: 16.059004, longitude: 108.245001 },
    ]);
    const sigB = computeDayRoutingSignature('driving', [
      { stopOrder: 1, latitude: 16.059004, longitude: 108.245001 },
      { stopOrder: 2, latitude: 16.061001, longitude: 108.227002 },
    ]);
    const sigReordered = computeDayRoutingSignature('driving', [
      { stopOrder: 1, latitude: 16.061001, longitude: 108.227002 },
      { stopOrder: 2, latitude: 16.059004, longitude: 108.245001 },
    ]);
    const sigWalking = computeDayRoutingSignature('walking', [
      { stopOrder: 1, latitude: 16.059004, longitude: 108.245001 },
      { stopOrder: 2, latitude: 16.061001, longitude: 108.227002 },
    ]);

    expect(sigA).toBe(sigB);
    expect(sigA).not.toBe(sigReordered);
    expect(sigA).not.toBe(sigWalking);
  });

  it('calculates per-day route preview and skips Mapbox for days with fewer than 2 stops', async () => {
    const getRoute = jest.fn().mockResolvedValue({
      totalDistanceKm: 5.4,
      totalTravelMinutes: 14.5,
      legs: [{ fromOrder: 1, toOrder: 2, distanceKm: 5.4, durationMinutes: 14.5 }],
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [108.245, 16.059],
          [108.227, 16.061],
        ] as [number, number][],
      },
    });
    const service = new ItineraryRoutingService({
      getRoute,
    } as unknown as MapboxDirectionsClient);

    const summary = await service.calculatePreview({
      profile: 'driving',
      days: [
        {
          date: '2026-12-20',
          stops: [
            { stopOrder: 2, latitude: 16.061, longitude: 108.227 },
            { stopOrder: 1, latitude: 16.059, longitude: 108.245 },
          ],
        },
        {
          date: '2026-12-21',
          stops: [{ stopOrder: 1, latitude: 16.1, longitude: 108.277 }],
        },
      ],
    });

    expect(getRoute).toHaveBeenCalledTimes(1);
    expect(summary.totalDistanceKm).toBe(5.4);
    expect(summary.totalTravelMinutes).toBe(14.5);
    expect(summary.days).toHaveLength(2);
    expect(summary.days[0]?.geometry?.coordinates).toHaveLength(2);
    expect(summary.days[1]?.geometry).toBeNull();
    expect(summary.days[1]?.totalDistanceKm).toBe(0);

    // Output must pass JSONB persistence validator unchanged
    const validated = validateAndNormalizeRoutingSummary(summary);
    expect(validated?.days).toHaveLength(2);
  });

  it('rejects oversized or malformed routingSummary payloads', () => {
    expect(() =>
      validateAndNormalizeRoutingSummary({
        version: 2,
        defaultProfile: 'driving',
        calculatedAt: new Date().toISOString(),
        totalDistanceKm: 0,
        totalTravelMinutes: 0,
        days: [],
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateAndNormalizeRoutingSummary({
        version: 1,
        defaultProfile: 'driving',
        calculatedAt: new Date().toISOString(),
        totalDistanceKm: 1,
        totalTravelMinutes: 5,
        days: [
          {
            date: '2026-12-20',
            profile: 'driving',
            source: 'mapbox_directions',
            signature: 'sig',
            stopCount: 2,
            totalDistanceKm: -1,
            totalTravelMinutes: 5,
            legs: [],
            geometry: null,
          },
        ],
      }),
    ).toThrow(BadRequestException);
  });

  it('caches Mapbox route results by day signature and fails open on cache errors', async () => {
    const store = new Map<string, unknown>();
    const cache = {
      get: jest.fn(async (key: string) => store.get(key)),
      set: jest.fn(async (key: string, value: unknown) => {
        store.set(key, value);
      }),
    };
    const getRoute = jest.fn().mockResolvedValue({
      totalDistanceKm: 4.2,
      totalTravelMinutes: 11,
      legs: [{ fromOrder: 1, toOrder: 2, distanceKm: 4.2, durationMinutes: 11 }],
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [108.245, 16.059],
          [108.227, 16.061],
        ] as [number, number][],
      },
    });
    const service = new ItineraryRoutingService(
      { getRoute } as unknown as MapboxDirectionsClient,
      cache as unknown as ConstructorParameters<typeof ItineraryRoutingService>[1],
    );

    const request = {
      profile: 'driving' as const,
      days: [
        {
          date: '2026-12-20',
          stops: [
            { stopOrder: 1, latitude: 16.059, longitude: 108.245 },
            { stopOrder: 2, latitude: 16.061, longitude: 108.227 },
          ],
        },
      ],
    };

    const first = await service.calculatePreview(request);
    const second = await service.calculatePreview(request);

    expect(getRoute).toHaveBeenCalledTimes(1);
    expect(cache.set).toHaveBeenCalledTimes(1);
    expect(second.days[0]?.totalDistanceKm).toBe(first.days[0]?.totalDistanceKm);

    cache.get.mockRejectedValueOnce(new Error('redis down'));
    const fallback = await service.calculatePreview(request);
    expect(getRoute).toHaveBeenCalledTimes(2);
    expect(fallback.days[0]?.totalDistanceKm).toBe(4.2);
  });
});
