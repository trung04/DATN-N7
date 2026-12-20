import { useEffect, useMemo, type RefObject } from 'react'
import type { GeoJSONSource, Map as MapboxMap } from 'mapbox-gl'
import type { ItineraryRoutingSummary, MapRouteDisplayScope, Stopover } from '@/types/domain'
import { dayRouteColor, isDayRoutingCurrent } from '../routing-summary'

export function useMapRoutesLayer({
  mapRef,
  mapReady,
  stops,
  days,
  activeDay,
  routingSummary,
  routeDisplayScope,
}: {
  mapRef: RefObject<MapboxMap | null>
  mapReady: boolean
  stops: readonly Stopover[]
  days: readonly string[]
  activeDay: string
  routingSummary: ItineraryRoutingSummary | null
  routeDisplayScope: MapRouteDisplayScope
}) {
  const renderedRouteDays = useMemo(() => {
    if (!routingSummary?.days.length) return []
    return routingSummary.days
      .filter(day => {
        if (!day.geometry || day.geometry.coordinates.length < 2) return false
        if (!isDayRoutingCurrent(day, stops, day.date)) return false
        return routeDisplayScope === 'all_days' || day.date === activeDay
      })
      .map(day => {
        const dayIndex = Math.max(0, days.indexOf(day.date))
        return {
          ...day,
          dayIndex,
          color: dayRouteColor(dayIndex),
          isActive: day.date === activeDay,
        }
      })
  }, [activeDay, days, routeDisplayScope, routingSummary, stops])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const source = map.getSource('itinerary-routes') as GeoJSONSource | undefined
    if (!source) return
    source.setData({
      type: 'FeatureCollection',
      features: renderedRouteDays.map(day => ({
        type: 'Feature',
        properties: {
          date: day.date,
          color: day.color,
          active: day.isActive,
        },
        geometry: day.geometry!,
      })),
    })
  }, [mapReady, mapRef, renderedRouteDays])

  return renderedRouteDays
}
