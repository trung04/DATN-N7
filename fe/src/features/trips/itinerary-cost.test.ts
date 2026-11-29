import { describe, expect, it } from 'vitest'
import type { Stopover, TravelActivity } from '@/types/domain'
import { activityCostInputValue, itineraryCostSummary, parseActivityCostInput } from './itinerary-cost'

const stops = [{ id: 'stop-1' }, { id: 'stop-2' }] as Stopover[]

describe('itinerary costs', () => {
  it('subtracts only this itinerary activity costs from its budget', () => {
    const activities = [
      { stopId: 'stop-1', cost: 150_000 },
      { stopId: 'stop-2', cost: 50_000 },
      { stopId: 'another-trip-stop', cost: 900_000 },
    ] as TravelActivity[]

    expect(itineraryCostSummary(1_000_000, stops, activities)).toEqual({
      spent: 200_000,
      remaining: 800_000,
      overBudget: 0,
    })
  })

  it('reports the amount over budget', () => {
    const activities = [{ stopId: 'stop-1', cost: 1_200_000 }] as TravelActivity[]
    expect(itineraryCostSummary(1_000_000, stops, activities)).toEqual({
      spent: 1_200_000,
      remaining: -200_000,
      overBudget: 200_000,
    })
  })

  it('keeps an empty zero-cost field and rejects negative signs', () => {
    expect(activityCostInputValue(0)).toBe('')
    expect(parseActivityCostInput('')).toBe(0)
    expect(parseActivityCostInput('-250000')).toBe(250_000)
    expect(parseActivityCostInput('100.000 ₫')).toBe(100_000)
  })
})
