import { describe, expect, it } from 'vitest'
import type { ItineraryRoutingSummary, Stopover } from '@/types/domain'
import {
  computeDayRoutingSignature,
  dayRoutingSignatureFromStops,
  isDayRoutingCurrent,
  mergeCalculatedRoutingSummary,
} from './routing-summary'

const makeStop = (overrides: Partial<Stopover>): Stopover => ({
  id: 'tmp-1',
  tripId: 'draft',
  name: 'Mỹ Khê',
  address: 'Đà Nẵng',
  lat: 16.059,
  lng: 108.245,
  start: '2026-12-20T09:00',
  end: '2026-12-20T10:30',
  order: 1,
  note: '',
  ...overrides,
})

describe('routing-summary helpers', () => {
  it('produces identical signatures across temp IDs and DB UUIDs, and detects reorder', () => {
    const draftStops = [
      makeStop({ id: 'tmp-1', start: '2026-12-20T09:00', end: '2026-12-20T10:30', lat: 16.059, lng: 108.245, order: 1 }),
      makeStop({ id: 'tmp-2', start: '2026-12-20T11:00', end: '2026-12-20T12:00', lat: 16.061, lng: 108.227, order: 2 }),
    ]
    const savedStops = [
      makeStop({ id: 'uuid-aaa', start: '2026-12-20T09:00', end: '2026-12-20T10:30', lat: 16.059, lng: 108.245, order: 1 }),
      makeStop({ id: 'uuid-bbb', start: '2026-12-20T11:00', end: '2026-12-20T12:00', lat: 16.061, lng: 108.227, order: 2 }),
    ]
    const reorderedStops = [
      makeStop({ id: 'uuid-bbb', start: '2026-12-20T09:00', end: '2026-12-20T10:30', lat: 16.061, lng: 108.227, order: 1 }),
      makeStop({ id: 'uuid-aaa', start: '2026-12-20T11:00', end: '2026-12-20T12:00', lat: 16.059, lng: 108.245, order: 2 }),
    ]

    const sigDraft = dayRoutingSignatureFromStops('driving', draftStops, '2026-12-20')
    const sigSaved = dayRoutingSignatureFromStops('driving', savedStops, '2026-12-20')
    const sigReordered = dayRoutingSignatureFromStops('driving', reorderedStops, '2026-12-20')

    expect(sigDraft).toBe(sigSaved)
    expect(sigDraft).not.toBe(sigReordered)
    expect(sigDraft).toBe(
      computeDayRoutingSignature('driving', [
        { stopOrder: 1, latitude: 16.059, longitude: 108.245 },
        { stopOrder: 2, latitude: 16.061, longitude: 108.227 },
      ]),
    )
  })

  it('merges newly calculated day routes with still-fresh existing days', () => {
    const stops = [
      makeStop({ id: 's1', start: '2026-12-20T09:00', end: '2026-12-20T10:00', lat: 16.059, lng: 108.245, order: 1 }),
      makeStop({ id: 's2', start: '2026-12-20T11:00', end: '2026-12-20T12:00', lat: 16.061, lng: 108.227, order: 2 }),
      makeStop({ id: 's3', start: '2026-12-21T09:00', end: '2026-12-21T10:00', lat: 16.1, lng: 108.277, order: 3 }),
      makeStop({ id: 's4', start: '2026-12-21T11:00', end: '2026-12-21T12:00', lat: 16.07, lng: 108.22, order: 4 }),
    ]
    const existing: ItineraryRoutingSummary = {
      version: 1,
      defaultProfile: 'driving',
      calculatedAt: '2026-12-10T00:00:00Z',
      totalDistanceKm: 4.0,
      totalTravelMinutes: 12,
      days: [
        {
          date: '2026-12-20',
          profile: 'driving',
          source: 'mapbox_directions',
          signature: dayRoutingSignatureFromStops('driving', stops, '2026-12-20'),
          stopCount: 2,
          totalDistanceKm: 4.0,
          totalTravelMinutes: 12,
          legs: [{ fromOrder: 1, toOrder: 2, distanceKm: 4.0, durationMinutes: 12 }],
          geometry: { type: 'LineString', coordinates: [[108.245, 16.059], [108.227, 16.061]] },
        },
      ],
    }
    const calculated: ItineraryRoutingSummary = {
      version: 1,
      defaultProfile: 'driving',
      calculatedAt: '2026-12-10T01:00:00Z',
      totalDistanceKm: 6.5,
      totalTravelMinutes: 18,
      days: [
        {
          date: '2026-12-21',
          profile: 'driving',
          source: 'mapbox_directions',
          signature: dayRoutingSignatureFromStops('driving', stops, '2026-12-21'),
          stopCount: 2,
          totalDistanceKm: 6.5,
          totalTravelMinutes: 18,
          legs: [{ fromOrder: 1, toOrder: 2, distanceKm: 6.5, durationMinutes: 18 }],
          geometry: { type: 'LineString', coordinates: [[108.277, 16.1], [108.22, 16.07]] },
        },
      ],
    }

    const merged = mergeCalculatedRoutingSummary(
      existing,
      calculated,
      ['2026-12-20', '2026-12-21'],
      stops,
    )
    expect(merged.days).toHaveLength(2)
    expect(merged.totalDistanceKm).toBe(10.5)
    expect(merged.totalTravelMinutes).toBe(30)
    expect(isDayRoutingCurrent(merged.days[0], stops, '2026-12-20', 'driving')).toBe(true)
    expect(isDayRoutingCurrent(merged.days[1], stops, '2026-12-21', 'driving')).toBe(true)
  })
})
