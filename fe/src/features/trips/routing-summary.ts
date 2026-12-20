import type {
  ItineraryRoutingDaySummary,
  ItineraryRoutingLeg,
  ItineraryRoutingSummary,
  PlannerResult,
  RoutingProfile,
  Stopover,
} from '@/types/domain'
import { stopOverlapsDay } from './trip-schedule'

export const DAY_ROUTE_COLORS = [
  '#1E3A5F',
  '#0D9488',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#2563EB',
  '#059669',
  '#DB2777',
] as const

export function dayRouteColor(dayIndex: number): string {
  const clampedDayIndex = Math.max(0, dayIndex)
  return DAY_ROUTE_COLORS[clampedDayIndex % DAY_ROUTE_COLORS.length]!
}

export function orderedDayStopsWithCoords(
  stops: readonly Stopover[],
  date: string,
): Array<{ stop: Stopover; stopOrder: number; latitude: number; longitude: number }> {
  const dayStops = stops
    .filter(stop => stopOverlapsDay(stop, date))
    .sort((left, right) => left.start.localeCompare(right.start) || left.order - right.order)

  const orderedStops: Array<{ stop: Stopover; stopOrder: number; latitude: number; longitude: number }> = []
  dayStops.forEach((stop, index) => {
    if (
      typeof stop.lat === 'number'
      && Number.isFinite(stop.lat)
      && typeof stop.lng === 'number'
      && Number.isFinite(stop.lng)
    ) {
      orderedStops.push({
        stop,
        stopOrder: index + 1,
        latitude: stop.lat,
        longitude: stop.lng,
      })
    }
  })
  return orderedStops
}

/**
 * Deterministic per-day signature matching Backend `computeDayRoutingSignature`.
 * Uses transport profile + ordered (stopOrder, lat5, lng5) so saved DB summaries
 * remain valid when frontend temp IDs are replaced with DB UUIDs on save.
 */
export function computeDayRoutingSignature(
  profile: RoutingProfile,
  stops: ReadonlyArray<{ stopOrder: number; latitude: number; longitude: number }>,
): string {
  const orderedStops = [...stops].sort((left, right) => left.stopOrder - right.stopOrder)
  const serializedStops = orderedStops
    .map(stop => `${stop.stopOrder}:${stop.latitude.toFixed(5)},${stop.longitude.toFixed(5)}`)
    .join(';')
  return `${profile}|${serializedStops}`
}

export function dayRoutingSignatureFromStops(
  profile: RoutingProfile,
  stops: readonly Stopover[],
  date: string,
): string {
  return computeDayRoutingSignature(profile, orderedDayStopsWithCoords(stops, date))
}

export function isDayRoutingCurrent(
  daySummary: ItineraryRoutingDaySummary | undefined,
  stops: readonly Stopover[],
  date: string,
  expectedProfile?: RoutingProfile,
): boolean {
  if (!daySummary) return false
  if (expectedProfile && daySummary.profile !== expectedProfile) return false
  const currentSignature = dayRoutingSignatureFromStops(daySummary.profile, stops, date)
  return daySummary.signature === currentSignature
}

export function buildAiRoutingSummary(
  preview: PlannerResult,
  stops: readonly Stopover[],
  profile: RoutingProfile = 'driving',
): ItineraryRoutingSummary | null {
  const routingDays = preview.routingDays
  if (!routingDays?.length) return null

  const daySummaries: ItineraryRoutingDaySummary[] = routingDays.map(routingDay => {
    const dayStops = stops
      .filter(stop => stopOverlapsDay(stop, routingDay.date))
      .sort((left, right) => left.start.localeCompare(right.start) || left.order - right.order)

    const legs: ItineraryRoutingLeg[] = []
    for (let stopIndex = 1; stopIndex < dayStops.length; stopIndex++) {
      const stop = dayStops[stopIndex]!
      if (
        typeof stop.distanceKmFromPrevious === 'number'
        || typeof stop.travelMinutesFromPrevious === 'number'
      ) {
        legs.push({
          fromOrder: stopIndex,
          toOrder: stopIndex + 1,
          distanceKm: stop.distanceKmFromPrevious ?? 0,
          durationMinutes: stop.travelMinutesFromPrevious ?? 0,
        })
      }
    }

    return {
      date: routingDay.date,
      profile,
      source: 'ai_preview',
      signature: dayRoutingSignatureFromStops(profile, stops, routingDay.date),
      stopCount: dayStops.length,
      totalDistanceKm: routingDay.totalDistanceKm ?? null,
      totalTravelMinutes: routingDay.totalTravelMinutes ?? null,
      legs,
      returnLeg: routingDay.returnLeg
        ? {
            distanceKm: routingDay.returnLeg.distanceKm,
            durationMinutes: routingDay.returnLeg.travelMinutes,
          }
        : null,
      geometry: null,
      warnings: [],
    }
  })

  const hasTotalDistance = daySummaries.some(summary => summary.totalDistanceKm !== null)
  const hasTotalDuration = daySummaries.some(summary => summary.totalTravelMinutes !== null)
  return {
    version: 1,
    defaultProfile: profile,
    calculatedAt: new Date().toISOString(),
    totalDistanceKm: hasTotalDistance
      ? Math.round(daySummaries.reduce((sum, summary) => sum + (summary.totalDistanceKm ?? 0), 0) * 100) / 100
      : preview.totalDistanceKm ?? null,
    totalTravelMinutes: hasTotalDuration
      ? Math.round(daySummaries.reduce((sum, summary) => sum + (summary.totalTravelMinutes ?? 0), 0) * 10) / 10
      : null,
    days: daySummaries,
  }
}

export function mergeCalculatedRoutingSummary(
  existing: ItineraryRoutingSummary | null | undefined,
  calculated: ItineraryRoutingSummary,
  tripDays: readonly string[],
  stops: readonly Stopover[],
): ItineraryRoutingSummary {
  const summariesByDate = new Map<string, ItineraryRoutingDaySummary>()
  for (const daySummary of existing?.days ?? []) {
    if (
      tripDays.includes(daySummary.date)
      && isDayRoutingCurrent(daySummary, stops, daySummary.date, calculated.defaultProfile)
    ) {
      summariesByDate.set(daySummary.date, daySummary)
    }
  }
  for (const daySummary of calculated.days) {
    if (tripDays.includes(daySummary.date)) {
      summariesByDate.set(daySummary.date, daySummary)
    }
  }
  const mergedDays = tripDays
    .map(date => summariesByDate.get(date))
    .filter((summary): summary is ItineraryRoutingDaySummary => Boolean(summary))

  const hasTotalDistance = mergedDays.some(summary => summary.totalDistanceKm !== null)
  const hasTotalDuration = mergedDays.some(summary => summary.totalTravelMinutes !== null)
  return {
    version: 1,
    defaultProfile: calculated.defaultProfile,
    calculatedAt: calculated.calculatedAt,
    totalDistanceKm: hasTotalDistance
      ? Math.round(mergedDays.reduce((sum, summary) => sum + (summary.totalDistanceKm ?? 0), 0) * 100) / 100
      : null,
    totalTravelMinutes: hasTotalDuration
      ? Math.round(mergedDays.reduce((sum, summary) => sum + (summary.totalTravelMinutes ?? 0), 0) * 10) / 10
      : null,
    days: mergedDays,
  }
}

export function formatDistanceKm(distanceKm: number | null | undefined): string {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm)) return '— km'
  return `${distanceKm.toFixed(1)} km`
}

export function formatTravelMinutes(totalMinutes: number | null | undefined): string {
  if (typeof totalMinutes !== 'number' || !Number.isFinite(totalMinutes)) return ''
  const roundedMinutes = Math.round(totalMinutes)
  if (roundedMinutes < 60) return `${roundedMinutes} phút`
  const hours = Math.floor(roundedMinutes / 60)
  const remainingMinutes = roundedMinutes % 60
  return remainingMinutes > 0 ? `${hours}g ${remainingMinutes}p` : `${hours} giờ`
}

export function formatRoutingSummaryLine(
  distanceKm: number | null | undefined,
  totalMinutes: number | null | undefined,
): string {
  const parts: string[] = []
  if (typeof distanceKm === 'number' && Number.isFinite(distanceKm)) {
    parts.push(`${distanceKm.toFixed(1)} km`)
  }
  if (typeof totalMinutes === 'number' && Number.isFinite(totalMinutes)) {
    parts.push(formatTravelMinutes(totalMinutes))
  }
  return parts.join(' · ')
}
