import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import mapboxgl, { type Map as MapboxMap, type Marker } from 'mapbox-gl'

type Coordinates = [number, number]

export function useMapLiveLocation({
  mapRef,
  mapReady,
}: {
  mapRef: RefObject<MapboxMap | null>
  mapReady: boolean
}) {
  const liveLocationMarkerRef = useRef<Marker | null>(null)
  const centeredOnLiveLocationRef = useRef(false)
  const [liveTracking, setLiveTracking] = useState(false)
  const [liveLocation, setLiveLocation] = useState<{ coordinates: Coordinates; accuracy: number } | null>(null)
  const [liveLocationError, setLiveLocationError] = useState('')

  useEffect(() => {
    if (!liveTracking) return
    const watchId = navigator.geolocation.watchPosition(
      position => {
        const point: Coordinates = [position.coords.longitude, position.coords.latitude]
        setLiveLocation({ coordinates: point, accuracy: position.coords.accuracy })
        if (!centeredOnLiveLocationRef.current) {
          centeredOnLiveLocationRef.current = true
          mapRef.current?.flyTo({ center: point, zoom: 15, duration: 700 })
        }
      },
      error => {
        const message = error.code === error.PERMISSION_DENIED
          ? 'Bạn chưa cấp quyền vị trí cho trình duyệt.'
          : error.code === error.TIMEOUT
            ? 'Chưa lấy được vị trí. Hãy kiểm tra GPS hoặc kết nối mạng.'
            : 'Không thể xác định vị trí hiện tại.'
        setLiveLocationError(message)
        setLiveTracking(false)
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 },
    )
    return () => navigator.geolocation.clearWatch(watchId)
  }, [liveTracking, mapRef])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !liveLocation) {
      if (!liveLocation) {
        liveLocationMarkerRef.current?.remove()
        liveLocationMarkerRef.current = null
      }
      return
    }
    if (liveLocationMarkerRef.current) {
      liveLocationMarkerRef.current.setLngLat(liveLocation.coordinates)
      return
    }
    const element = document.createElement('div')
    element.className = 'itinerary-map-user-location'
    element.setAttribute('aria-label', 'Vị trí hiện tại của bạn')
    liveLocationMarkerRef.current = new mapboxgl.Marker({ element, anchor: 'center' })
      .setLngLat(liveLocation.coordinates)
      .addTo(map)
  }, [liveLocation, mapReady, mapRef])

  const startLiveTracking = () => {
    if (!navigator.geolocation) {
      setLiveLocationError('Trình duyệt này không hỗ trợ theo dõi vị trí.')
      return
    }
    setLiveLocationError('')
    setLiveTracking(true)
  }

  const stopLiveTracking = () => {
    setLiveTracking(false)
    setLiveLocation(null)
    centeredOnLiveLocationRef.current = false
  }

  const cleanupLiveMarker = useCallback(() => {
    liveLocationMarkerRef.current?.remove()
    liveLocationMarkerRef.current = null
  }, [])

  return {
    liveTracking,
    liveLocation,
    liveLocationError,
    startLiveTracking,
    stopLiveTracking,
    cleanupLiveMarker,
  }
}
