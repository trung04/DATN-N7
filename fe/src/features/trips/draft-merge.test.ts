import { describe, expect, it } from 'vitest'
import type { Itinerary, PlannerInput, PlannerResult, Stopover, TravelActivity } from '@/types/domain'
import { detectFormPromptConflicts, mergeAiPreviewIntoDraft } from './draft-merge'

const baseTrip: Itinerary = {
  id: 'trip-1',
  userId: 'u-1',
  name: 'Khám phá Đà Nẵng',
  city: 'Đà Nẵng',
  startDate: '2026-12-10',
  endDate: '2026-12-11',
  adults: 2,
  children: 0,
  budget: 6000000,
  note: '',
  source: 'demo-planner',
  status: 'DRAFT',
}

describe('detectFormPromptConflicts', () => {
  it('flags city, days, and guest mismatches between form and free-text note', () => {
    const form: PlannerInput = {
      city: 'Đà Nẵng',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      adults: 2,
      children: 0,
      budget: 5000000,
      interests: ['Biển'],
      style: 'Cân bằng',
      note: 'Muốn đi Huế 4 ngày cho 5 người',
    }
    const conflicts = detectFormPromptConflicts(form, ['Đà Nẵng', 'Huế', 'Đà Lạt'])
    expect(conflicts.map(c => c.field)).toEqual(['city', 'days', 'guests'])
    expect(conflicts[0]?.patch).toEqual({ city: 'Huế' })
    expect(conflicts[1]?.patch).toEqual({ endDate: '2026-12-13' })
    expect(conflicts[2]?.patch).toEqual({ adults: 5, children: 0 })
  })

  it('returns empty array when note has no contradictions with form', () => {
    const form: PlannerInput = {
      city: 'Đà Nẵng',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      adults: 2,
      children: 0,
      budget: 5000000,
      interests: ['Biển'],
      style: 'Cân bằng',
      note: 'Đi Đà Nẵng 2 ngày cho 2 người, ưu tiên hải sản buổi tối',
    }
    expect(detectFormPromptConflicts(form, ['Đà Nẵng', 'Huế'])).toEqual([])
  })
})

describe('mergeAiPreviewIntoDraft', () => {
  it('replaces only changedDay catalog stops while preserving other days, custom stops, and user costs', () => {
    const currentStops: Stopover[] = [
      { id: 's1', tripId: 'trip-1', placeId: 'p-1', name: 'Bảo tàng Chăm', address: 'Đà Nẵng', start: '2026-12-10T09:00', end: '2026-12-10T10:30', order: 1, note: '' },
      { id: 's2', tripId: 'trip-1', placeId: 'p-2', name: 'Cầu Rồng', address: 'Đà Nẵng', start: '2026-12-10T11:00', end: '2026-12-10T12:00', order: 2, note: '' },
      { id: 's-custom', tripId: 'trip-1', name: 'Quán cà phê quen', address: 'Sơn Trà', lat: 16.07, lng: 108.24, start: '2026-12-10T15:00', end: '2026-12-10T16:00', order: 3, note: 'Tự ghim' },
      { id: 's-day2', tripId: 'trip-1', placeId: 'p-3', name: 'Bãi biển Mỹ Khê', address: 'Đà Nẵng', start: '2026-12-11T09:00', end: '2026-12-11T11:00', order: 4, note: '' },
    ]
    const currentActivities: TravelActivity[] = [
      { id: 'a2', stopId: 's2', name: 'Check-in Cầu Rồng (đã sửa tay)', start: '2026-12-10T11:05', end: '2026-12-10T11:55', note: 'Nhớ mang máy ảnh', cost: 120000 },
      { id: 'a-custom', stopId: 's-custom', name: 'Uống cà phê muối', start: '2026-12-10T15:10', end: '2026-12-10T15:50', note: '', cost: 85000 },
      { id: 'a-day2', stopId: 's-day2', name: 'Tắm biển sáng', start: '2026-12-11T09:15', end: '2026-12-11T10:30', note: '', cost: 50000 },
    ]

    const preview: PlannerResult = {
      trip: { ...baseTrip },
      changedDay: 1,
      stops: [
        { id: 'ai-1', tripId: 'draft-1', placeId: 'p-2', name: 'Cầu Rồng', address: 'Đà Nẵng', start: '2026-12-10T09:30:00+07:00', end: '2026-12-10T11:00:00+07:00', order: 1, note: 'Xếp lại giờ' },
        { id: 'ai-2', tripId: 'draft-1', placeId: 'p-3', name: 'Bãi biển Mỹ Khê', address: 'Đà Nẵng', start: '2026-12-11T09:00:00+07:00', end: '2026-12-11T11:00:00+07:00', order: 2, note: '' },
      ],
      activities: [
        { id: 'ai-a1', stopId: 'ai-1', placeId: 'p-2', name: 'Cầu Rồng', start: '2026-12-10T09:30:00+07:00', end: '2026-12-10T11:00:00+07:00', order: 1, note: '', cost: null },
      ],
      totalCost: null,
      explanation: 'Đã bỏ Bảo tàng Chăm ở ngày 1.',
    }

    const merged = mergeAiPreviewIntoDraft({
      currentTrip: baseTrip,
      currentStops,
      currentActivities,
      preview,
    })

    expect(merged.updatedDay).toBe(1)
    expect(merged.droppedCustomStopsCount).toBe(0)
    expect(merged.stops.map(s => s.name)).toEqual([
      'Cầu Rồng',
      'Quán cà phê quen',
      'Bãi biển Mỹ Khê',
    ])
    // Preserved user-edited activity & cost on Cầu Rồng, clamped to new stop window
    const dragonAct = merged.activities.find(a => a.name.includes('Check-in Cầu Rồng'))
    expect(dragonAct).toBeDefined()
    expect(dragonAct?.cost).toBe(120000)
    expect(dragonAct?.start).toBe('2026-12-10T09:30')
    expect(dragonAct?.end).toBe('2026-12-10T11:00')
    // Preserved custom stop activity & Day 2 activity completely
    expect(merged.activities.some(a => a.id === 'a-custom' && a.cost === 85000)).toBe(true)
    expect(merged.activities.some(a => a.id === 'a-day2' && a.cost === 50000)).toBe(true)
  })

  it('adopts city, dates, and name from AI preview when starting from a blank draft', () => {
    const blankTrip: Itinerary = {
      id: '',
      userId: 'u-1',
      name: 'Lịch trình AI mới',
      city: '',
      startDate: '2026-12-04',
      endDate: '2026-12-05',
      adults: 2,
      children: 0,
      budget: 5000000,
      note: '',
      source: 'demo-planner',
      status: 'DRAFT',
    }
    const preview: PlannerResult = {
      trip: {
        ...baseTrip,
        id: 'draft-new-1',
        name: 'Đà Nẵng 2 ngày',
        city: 'Đà Nẵng',
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        adults: 2,
        children: 0,
      },
      stops: [
        { id: 'ai-1', tripId: 'draft-new-1', placeId: 'p-2', name: 'Cầu Rồng', address: 'Đà Nẵng', start: '2026-12-10T09:00:00+07:00', end: '2026-12-10T10:30:00+07:00', order: 1, note: '' },
      ],
      activities: [],
      totalCost: null,
      explanation: 'Lịch mới',
    }

    const merged = mergeAiPreviewIntoDraft({
      currentTrip: blankTrip,
      currentStops: [],
      currentActivities: [],
      preview,
    })

    expect(merged.trip.city).toBe('Đà Nẵng')
    expect(merged.trip.name).toBe('Đà Nẵng 2 ngày')
    expect(merged.trip.startDate).toBe('2026-12-10')
    expect(merged.trip.endDate).toBe('2026-12-11')
    expect(merged.stops).toHaveLength(1)
  })
})
