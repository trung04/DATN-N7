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
  const safe = Math.max(0, dayIndex)
  return DAY_ROUTE_COLORS[safe % DAY_ROUTE_COLORS.length]!
}

export function orderedDayStopsWithCoords(
  stops: readonly Stopover[],
  date: string,
): Array<{ stop: Stopover; stopOrder: number; latitude: number; longitude: number }> {
  const dayStops = stops
    .filter(stop => stopOverlapsDay(stop, date))
    .sort((a, b) => a.start.localeCompare(b.start) || a.order - b.order)

  const result: Array<{ stop: Stopover; stopOrder: number; latitude: number; longitude: number }> = []
  dayStops.forEach((stop, index) => {
    if (typeof stop.lat === 'number' && Number.isFinite(stop.lat) && typeof stop.lng === 'number' && Number.isFinite(stop.lng)) {
      result.push({
        stop,
        stopOrder: index + 1,
        latitude: stop.lat,
        longitude: stop.lng,
      })
    }
  })
  return result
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
  const ordered = [...stops].sort((a, b) => a.stopOrder - b.stopOrder)
  return `${profile}|${ordered
    .map(s => `${s.stopOrder}:${s.latitude.toFixed(5)},${s.longitude.toFixed(5)}`)
    .join(';')}`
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
  const currentSig = dayRoutingSignatureFromStops(daySummary.profile, stops, date)
  return daySummary.signature === currentSig
}

export function buildAiRoutingSummary(
  preview: PlannerResult,
  stops: readonly Stopover[],
  profile: RoutingProfile = 'driving',
): ItineraryRoutingSummary | null {
  const routingDays = preview.routingDays
  if (!routingDays?.length) return null

  const days: ItineraryRoutingDaySummary[] = routingDays.map(day => {
    const dayStops = stops
      .filter(stop => stopOverlapsDay(stop, day.date))
      .sort((a, b) => a.start.localeCompare(b.start) || a.order - b.order)

    const legs: ItineraryRoutingLeg[] = []
    for (let i = 1; i < dayStops.length; i++) {
      const stop = dayStops[i]!
      if (
        typeof stop.distanceKmFromPrevious === 'number' ||
        typeof stop.travelMinutesFromPrevious === 'number'
      ) {
        legs.push({
          fromOrder: i,
          toOrder: i + 1,
          distanceKm: stop.distanceKmFromPrevious ?? 0,
          durationMinutes: stop.travelMinutesFromPrevious ?? 0,
        })
      }
    }

    return {
      date: day.date,
      profile,
      source: 'ai_preview',
      signature: dayRoutingSignatureFromStops(profile, stops, day.date),
      stopCount: dayStops.length,
      totalDistanceKm: day.totalDistanceKm ?? null,
      totalTravelMinutes: day.totalTravelMinutes ?? null,
      legs,
      returnLeg: day.returnLeg
        ? {
            distanceKm: day.returnLeg.distanceKm,
            durationMinutes: day.returnLeg.travelMinutes,
          }
        : null,
      geometry: null,
      warnings: [],
    }
  })

  const hasDist = days.some(d => d.totalDistanceKm !== null)
  const hasDur = days.some(d => d.totalTravelMinutes !== null)
  return {
    version: 1,
    defaultProfile: profile,
    calculatedAt: new Date().toISOString(),
    totalDistanceKm: hasDist
      ? Math.round(days.reduce((sum, d) => sum + (d.totalDistanceKm ?? 0), 0) * 100) / 100
      : preview.totalDistanceKm ?? null,
    totalTravelMinutes: hasDur
      ? Math.round(days.reduce((sum, d) => sum + (d.totalTravelMinutes ?? 0), 0) * 10) / 10
      : null,
    days,
  }
}

export function mergeCalculatedRoutingSummary(
  existing: ItineraryRoutingSummary | null | undefined,
  calculated: ItineraryRoutingSummary,
  tripDays: readonly string[],
  stops: readonly Stopover[],
): ItineraryRoutingSummary {
  const byDate = new Map<string, ItineraryRoutingDaySummary>()
  for (const day of existing?.days ?? []) {
    if (tripDays.includes(day.date) && isDayRoutingCurrent(day, stops, day.date, calculated.defaultProfile)) {
      byDate.set(day.date, day)
    }
  }
  for (const day of calculated.days) {
    if (tripDays.includes(day.date)) {
      byDate.set(day.date, day)
    }
  }
  const mergedDays = tripDays
    .map(date => byDate.get(date))
    .filter((d): d is ItineraryRoutingDaySummary => Boolean(d))

  const hasDist = mergedDays.some(d => d.totalDistanceKm !== null)
  const hasDur = mergedDays.some(d => d.totalTravelMinutes !== null)
  return {
    version: 1,
    defaultProfile: calculated.defaultProfile,
    calculatedAt: calculated.calculatedAt,
    totalDistanceKm: hasDist
      ? Math.round(mergedDays.reduce((sum, d) => sum + (d.totalDistanceKm ?? 0), 0) * 100) / 100
      : null,
    totalTravelMinutes: hasDur
      ? Math.round(mergedDays.reduce((sum, d) => sum + (d.totalTravelMinutes ?? 0), 0) * 10) / 10
      : null,
    days: mergedDays,
  }
}

export function formatDistanceKm(km: number | null | undefined): string {
  if (typeof km !== 'number' || !Number.isFinite(km)) return '— km'
  return `${km.toFixed(1)} km`
}

export function formatTravelMinutes(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return ''
  const rounded = Math.round(minutes)
  if (rounded < 60) return `${rounded} phút`
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  return m > 0 ? `${h}g ${m}p` : `${h} giờ`
}

export function formatRoutingSummaryLine(
  distanceKm: number | null | undefined,
  minutes: number | null | undefined,
): string {
  const parts: string[] = []
  if (typeof distanceKm === 'number' && Number.isFinite(distanceKm)) {
    parts.push(`${distanceKm.toFixed(1)} km`)
  }
  if (typeof minutes === 'number' && Number.isFinite(minutes)) {
    parts.push(formatTravelMinutes(minutes))
  }
  return parts.join(' · ')
}
