import type { Stopover, TravelActivity } from '@/types/domain'

export interface ItineraryCostSummary {
  spent: number
  remaining: number
  overBudget: number
}

export function itineraryCostSummary(
  budget: number,
  stops: Stopover[],
  activities: TravelActivity[],
): ItineraryCostSummary {
  const stopIds = new Set(stops.map(stop => stop.id))
  const spent = activities.reduce((total, activity) => {
    if (!stopIds.has(activity.stopId) || !Number.isFinite(activity.cost)) return total
    return total + Math.max(0, activity.cost)
  }, 0)
  const remaining = budget - spent
  return { spent, remaining, overBudget: Math.max(0, -remaining) }
}

export function parseActivityCostInput(raw: string): number {
  const digits = raw.replace(/\D/g, '')
  return digits ? Number(digits) : 0
}

export function activityCostInputValue(cost: number): string {
  return cost > 0 && Number.isFinite(cost) ? String(cost) : ''
}
