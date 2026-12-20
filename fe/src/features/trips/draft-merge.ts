import { addDay, nights } from '@/lib/utils'
import type {
  Itinerary,
  PlannerInput,
  PlannerResult,
  Stopover,
  TravelActivity,
} from '@/types/domain'

export interface FormPromptConflict {
  field: 'city' | 'days' | 'guests'
  message: string
  patch: Partial<PlannerInput>
}

function stripVietnameseDiacritics(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}

export function detectFormPromptConflicts(
  form: PlannerInput,
  knownCities: string[],
): FormPromptConflict[] {
  const note = form.note.trim()
  if (!note) return []
  const normalizedNote = stripVietnameseDiacritics(note)
  const conflicts: FormPromptConflict[] = []

  // Check city conflict
  const normalizedFormCity = stripVietnameseDiacritics(form.city)
  const mentionedCities = knownCities.filter(city => {
    const normalizedCity = stripVietnameseDiacritics(city)
    if (!normalizedCity || normalizedCity === normalizedFormCity) return false
    const escaped = normalizedCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(normalizedNote)
  })
  if (mentionedCities.length === 1) {
    const targetCity = mentionedCities[0]!
    conflicts.push({
      field: 'city',
      message: `Form đang chọn "${form.city}", nhưng ghi chú nhắc tới "${targetCity}".`,
      patch: { city: targetCity },
    })
  }

  // Check days conflict
  const dayMatch = normalizedNote.match(/\b(\d{1,2})\s*ngay\b/)
  if (dayMatch) {
    const noteDays = Number(dayMatch[1])
    const formDays = nights(form.startDate, form.endDate) + 1
    if (noteDays >= 1 && noteDays <= 14 && noteDays !== formDays) {
      conflicts.push({
        field: 'days',
        message: `Form đang đặt ${formDays} ngày, nhưng ghi chú viết ${noteDays} ngày.`,
        patch: { endDate: addDay(form.startDate, noteDays - 1) },
      })
    }
  }

  // Check guests conflict
  const guestMatch = normalizedNote.match(/\b(\d{1,2})\s*nguoi\b/)
  if (guestMatch) {
    const noteGuests = Number(guestMatch[1])
    const formGuests = form.adults + form.children
    if (noteGuests >= 1 && noteGuests <= 100 && noteGuests !== formGuests) {
      conflicts.push({
        field: 'guests',
        message: `Form đang đặt ${formGuests} khách, nhưng ghi chú viết ${noteGuests} người.`,
        patch: { adults: noteGuests, children: 0 },
      })
    }
  }

  return conflicts
}

function normalizeDateTimeLocal(value: string): string {
  const trimmed = value.trim()
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 16)
  }
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return trimmed
  const shifted = new Date(parsed.getTime() + 7 * 60 * 60 * 1000)
  return shifted.toISOString().slice(0, 16)
}

function clampActivitiesIntoStop(
  activities: TravelActivity[],
  newStop: Stopover,
): TravelActivity[] {
  return activities
    .sort((left, right) => left.start.localeCompare(right.start))
    .map((activity, index) => {
      const fitsWithinStop = activity.start >= newStop.start && activity.end <= newStop.end && activity.start < activity.end
      return {
        ...activity,
        stopId: newStop.id,
        order: index + 1,
        start: fitsWithinStop ? activity.start : newStop.start,
        end: fitsWithinStop ? activity.end : newStop.end,
      }
    })
}

export interface MergeDraftResult {
  trip: Itinerary
  stops: Stopover[]
  activities: TravelActivity[]
  droppedCustomStopsCount: number
  updatedDay: number | null
}

export function mergeAiPreviewIntoDraft({
  currentTrip,
  currentStops,
  currentActivities,
  preview,
}: {
  currentTrip: Itinerary
  currentStops: Stopover[]
  currentActivities: TravelActivity[]
  preview: PlannerResult
}): MergeDraftResult {
  const tripId = currentTrip.id || preview.trip.id
  const incomingStops: Stopover[] = preview.stops.map(stop => ({
    ...stop,
    tripId,
    start: normalizeDateTimeLocal(stop.start),
    end: normalizeDateTimeLocal(stop.end),
  }))
  const incomingActivities: TravelActivity[] = preview.activities.map(activity => ({
    ...activity,
    start: normalizeDateTimeLocal(activity.start),
    end: normalizeDateTimeLocal(activity.end),
    cost: activity.cost ?? 0,
  }))

  const sameCity = stripVietnameseDiacritics(currentTrip.city) === stripVietnameseDiacritics(preview.trip.city)
  const sameRange =
    currentTrip.startDate === preview.trip.startDate &&
    currentTrip.endDate === preview.trip.endDate
  const isBlankDraft = !currentTrip.city.trim() || currentStops.length === 0

  const nextTrip: Itinerary = {
    ...currentTrip,
    city: preview.trip.city,
    startDate: preview.trip.startDate,
    endDate: preview.trip.endDate,
    adults: preview.trip.adults,
    children: preview.trip.children,
    name:
      isBlankDraft ||
      currentTrip.name === 'Lịch trình AI mới' ||
      (!sameCity && currentTrip.name === `Khám phá ${currentTrip.city}`)
        ? preview.trip.name || `Khám phá ${preview.trip.city}`
        : currentTrip.name,
    note: currentTrip.note.trim() ? currentTrip.note : preview.trip.note,
  }

  // Index previous catalog stops by "YYYY-MM-DD::placeId" to preserve user-edited activities & costs
  const prevStopByDatePlace = new Map<string, Stopover>()
  const prevActivitiesByStopId = new Map<string, TravelActivity[]>()
  for (const activity of currentActivities) {
    const stopActivities = prevActivitiesByStopId.get(activity.stopId) ?? []
    stopActivities.push(activity)
    prevActivitiesByStopId.set(activity.stopId, stopActivities)
  }
  for (const stop of currentStops) {
    if (stop.placeId) {
      prevStopByDatePlace.set(`${stop.start.slice(0, 10)}::${stop.placeId}`, stop)
    }
  }

  const resolveIncomingActivities = (stop: Stopover): TravelActivity[] => {
    if (stop.placeId) {
      const prev = prevStopByDatePlace.get(`${stop.start.slice(0, 10)}::${stop.placeId}`)
      if (prev) {
        const prevActs = prevActivitiesByStopId.get(prev.id) ?? []
        if (prevActs.length > 0) {
          return clampActivitiesIntoStop(prevActs, stop)
        }
      }
    }
    return incomingActivities
      .filter(activity => activity.stopId === stop.id)
      .map((activity, index) => ({ ...activity, order: index + 1 }))
  }

  // Single-day surgical merge: keep all other days + custom stops intact
  if (preview.changedDay && preview.changedDay >= 1 && sameCity && sameRange) {
    const changedDate = addDay(currentTrip.startDate, preview.changedDay - 1)
    const preservedStops = currentStops.filter(
      stop => stop.start.slice(0, 10) !== changedDate || !stop.placeId,
    )
    const preservedStopIds = new Set(preservedStops.map(stop => stop.id))
    const preservedActivities = currentActivities.filter(activity =>
      preservedStopIds.has(activity.stopId),
    )

    const replacementDayStops = incomingStops.filter(
      stop => stop.start.slice(0, 10) === changedDate,
    )
    const replacementActivities = replacementDayStops.flatMap(resolveIncomingActivities)

    const mergedStops = [...preservedStops, ...replacementDayStops]
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((stop, index) => ({ ...stop, order: index + 1 }))

    return {
      trip: nextTrip,
      stops: mergedStops,
      activities: [...preservedActivities, ...replacementActivities],
      droppedCustomStopsCount: 0,
      updatedDay: preview.changedDay,
    }
  }

  // Full update: replace catalog stops, preserve valid custom stops in same city & date range
  const customStops = currentStops.filter(stop => !stop.placeId)
  const keptCustomStops = sameCity
    ? customStops.filter(
        stop =>
          stop.start.slice(0, 10) >= nextTrip.startDate &&
          stop.end.slice(0, 10) <= nextTrip.endDate,
      )
    : []
  const droppedCustomStopsCount = customStops.length - keptCustomStops.length
  const keptCustomIds = new Set(keptCustomStops.map(stop => stop.id))
  const keptCustomActivities = currentActivities.filter(activity =>
    keptCustomIds.has(activity.stopId),
  )

  const resolvedIncomingActivities = incomingStops.flatMap(resolveIncomingActivities)
  const mergedStops = [...incomingStops, ...keptCustomStops]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((stop, index) => ({ ...stop, order: index + 1 }))

  return {
    trip: nextTrip,
    stops: mergedStops,
    activities: [...resolvedIncomingActivities, ...keptCustomActivities],
    droppedCustomStopsCount,
    updatedDay: null,
  }
}
