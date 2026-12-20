import { useMemo, useState } from 'react'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import type { Itinerary, ItineraryRoutingSummary, RoutingProfile, Stopover } from '@/types/domain'
import {
  isDayRoutingCurrent,
  mergeCalculatedRoutingSummary,
  orderedDayStopsWithCoords,
} from '../routing-summary'

export function useTripRouteCalculation({
  trip,
  days,
  stops,
  routingSummary,
  routingProfile,
  setRoutingSummary,
  showToast,
}: {
  trip: Itinerary | null
  days: readonly string[]
  stops: readonly Stopover[]
  routingSummary: ItineraryRoutingSummary | null
  routingProfile: RoutingProfile
  setRoutingSummary: (summary: ItineraryRoutingSummary | null, markDirty?: boolean) => void
  showToast: (message: string, kind: 'success' | 'error') => void
}) {
  const [calculatingRoute, setCalculatingRoute] = useState(false)

  const canCalculateRoute = useMemo(
    () => days.some(date => orderedDayStopsWithCoords(stops, date).length >= 2),
    [days, stops],
  )

  const routeNeedsUpdate = useMemo(
    () =>
      days.some(date => {
        if (orderedDayStopsWithCoords(stops, date).length < 2) return false
        const existing = routingSummary?.days.find(summary => summary.date === date)
        return (
          !isDayRoutingCurrent(existing, stops, date, routingProfile)
          || existing?.source !== 'mapbox_directions'
          || !existing.geometry
        )
      }),
    [days, routingProfile, routingSummary, stops],
  )

  const handleCalculateRoute = async () => {
    if (!trip || calculatingRoute) return
    const targetDays = days
      .map(date => ({
        date,
        coords: orderedDayStopsWithCoords(stops, date),
      }))
      .filter(({ date, coords }) => {
        if (coords.length < 2) return false
        const existing = routingSummary?.days.find(summary => summary.date === date)
        return (
          !isDayRoutingCurrent(existing, stops, date, routingProfile)
          || existing?.source !== 'mapbox_directions'
          || !existing.geometry
        )
      })

    if (!targetDays.length) {
      showToast('Đường đi cho tất cả các ngày đã được cập nhật.', 'success')
      return
    }

    setCalculatingRoute(true)
    try {
      const calculated = await api.calculateItineraryRoute({
        profile: routingProfile,
        days: targetDays.map(({ date, coords }) => ({
          date,
          stops: coords.map(({ stopOrder, latitude, longitude }) => ({
            stopOrder,
            latitude,
            longitude,
          })),
        })),
      })
      const merged = mergeCalculatedRoutingSummary(routingSummary, calculated, days, stops)
      setRoutingSummary(merged, true)
      showToast(
        `Đã tính đường đi cho ${targetDays.length} ngày. Bấm Lưu để giữ vào lịch trình.`,
        'success',
      )
    } catch (routeError) {
      showToast(errorMessage(routeError), 'error')
    } finally {
      setCalculatingRoute(false)
    }
  }

  return {
    calculatingRoute,
    canCalculateRoute,
    routeNeedsUpdate,
    handleCalculateRoute,
  }
}
