import { useMapboxToken } from '@/lib/use-mapbox-token'
import { mapboxLocaleVi } from '@/lib/mapbox-locale'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import mapboxgl, { type GeoJSONSource, type Map as MapboxMap, type Marker } from 'mapbox-gl'
import {
  Check,
  LocateFixed,
  Navigation,
  Search,
  Square,
  X,
} from 'lucide-react'
import 'mapbox-gl/dist/mapbox-gl.css'
import type {
  Destination,
  ItineraryRoutingSummary,
  MapPlacePoint,
  MapPlaceQuery,
  MapRouteDisplayScope,
  Stopover,
} from '@/types/domain'
import { useMapPois, usePublicPlaceOptions } from '@/hooks/data'
import {
  MapboxGeocodingError,
  reverseGeocodeMapboxAddress,
  searchMapboxAddresses,
  searchPermanentMapboxAddress,
  type MapboxGeocodingResult,
} from '@/lib/mapbox-geocoding'
import { isMock } from '@/services'
import { api } from '@/services/api/client'
import { distanceKm, nextLiveStop } from './itinerary-live-progress'
import {
  dayRouteColor,
  formatRoutingSummaryLine,
  isDayRoutingCurrent,
} from './routing-summary'
import { stopOverlapsDay } from './trip-schedule'
import { destinationToMapPoint, itineraryMapCenter, mapPlacesToGeoJson, toggleCategory } from './map-place-geojson'
import { registerPoiPinIcons } from './map/pin-icons'
import { PoiDetailsCard } from './map/poi-details-card'
import { ItineraryPoiHoverCard } from './map/poi-hover-card'
import { SearchPlaceOption } from './map/search-place-option'

export { PoiDetailsCard }

type Coordinates = [number, number]

function stopCoordinates(stop: Stopover): Coordinates | null {
  return Number.isFinite(stop.lat) && Number.isFinite(stop.lng) ? [stop.lng!, stop.lat!] : null
}

const emptyMapPlaces = mapPlacesToGeoJson([])

export function ItineraryMap({
  city,
  stops,
  days = [],
  activeDay,
  activeStopId,
  selectedPlaceId,
  selectedPlace,
  selectedPlaceLoading,
  selectedPlaceError,
  routingSummary = null,
  routeDisplayScope = 'active_day',
  onChangeRouteDisplayScope,
  onMapClick,
  onChoosePlaceId,
  onSelectStop,
  onAddSelectedPlace,
  onCloseSelectedPlace,
}: {
  city: string
  stops: Stopover[]
  days?: string[]
  activeDay: string
  activeStopId?: string
  selectedPlaceId?: string
  selectedPlace?: Destination | null
  selectedPlaceLoading?: boolean
  selectedPlaceError?: string
  routingSummary?: ItineraryRoutingSummary | null
  routeDisplayScope?: MapRouteDisplayScope
  onChangeRouteDisplayScope?: (scope: MapRouteDisplayScope) => void
  onMapClick: (point: Coordinates, customStopName?: string, customStopAddress?: string) => void
  onChoosePlaceId: (placeId: string) => void
  onSelectStop: (stopId: string) => void
  onAddSelectedPlace: (place: Destination) => void
  onCloseSelectedPlace: () => void
}) {
  const token = useMapboxToken()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapboxMap | null>(null)
  const stopMarkersRef = useRef<Marker[]>([])
  const searchMarkerRef = useRef<Marker | null>(null)
  const pickedMarkerRef = useRef<Marker | null>(null)
  const liveLocationMarkerRef = useRef<Marker | null>(null)
  const centeredOnLiveLocationRef = useRef(false)
  const fittedInitialStopsRef = useRef(false)
  const viewportTimerRef = useRef<number | null>(null)
  const hoverCloseTimerRef = useRef<number | null>(null)
  const pendingCustomStopNameRef = useRef<string | null>(null)
  const onMapClickEvent = useEffectEvent(onMapClick)
  const onSelectStopEvent = useEffectEvent(onSelectStop)

  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState('')
  const [pickedPoint, setPickedPoint] = useState<{ coordinates: Coordinates; x: number; y: number } | null>(null)
  const [resolvingPickedAddress, setResolvingPickedAddress] = useState(false)
  const pickedCoordinatesRef = useRef<Coordinates | null>(null)

  const [hoveredPoiId, setHoveredPoiId] = useState<string | null>(null)
  const [hoverCardPos, setHoverCardPos] = useState<{ x: number; y: number } | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [dbSearchResults, setDbSearchResults] = useState<MapPlacePoint[]>([])
  const [dbSearching, setDbSearching] = useState(false)
  const [mapboxResults, setMapboxResults] = useState<MapboxGeocodingResult[]>([])
  const [mapboxSearching, setMapboxSearching] = useState(false)
  const [mapboxSearchError, setMapboxSearchError] = useState('')
  const [selectedMapboxResult, setSelectedMapboxResult] = useState<MapboxGeocodingResult | null>(null)
  const [selectedMapboxPoi, setSelectedMapboxPoi] = useState<MapPlacePoint | null>(null)
  const [selectedMapboxSearchText, setSelectedMapboxSearchText] = useState('')
  const [selectingCustomStop, setSelectingCustomStop] = useState(false)
  const [permanentSearchError, setPermanentSearchError] = useState('')
  const [resolvingPermanentSearch, setResolvingPermanentSearch] = useState(false)
  const [liveTracking, setLiveTracking] = useState(false)
  const [liveLocation, setLiveLocation] = useState<{ coordinates: Coordinates; accuracy: number } | null>(null)
  const [liveLocationError, setLiveLocationError] = useState('')
  const [completedStopIds, setCompletedStopIds] = useState<string[]>([])
  const [viewport, setViewport] = useState<Omit<MapPlaceQuery, 'categoryCodes'> | null>(null)
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])

  const placeOptions = usePublicPlaceOptions()
  const mapQuery = useMemo<MapPlaceQuery | null>(
    () => (viewport ? { ...viewport, categoryCodes: selectedCategories, view: 'card' } : null),
    [selectedCategories, viewport],
  )
  const mapPois = useMapPois(mapQuery, token)
  const visiblePlaces = useMemo(() => mapPois.data?.data ?? [], [mapPois.data?.data])

  const selectedMapboxDestination = useMemo<Destination | null>(
    () =>
      selectedMapboxPoi
        ? {
            id: selectedMapboxPoi.id,
            name: selectedMapboxPoi.name,
            city: selectedMapboxPoi.city ?? city,
            region: selectedMapboxPoi.address ?? selectedMapboxPoi.city ?? city,
            category: selectedMapboxPoi.categoryName ?? 'Địa điểm Mapbox',
            description:
              selectedMapboxPoi.description ?? 'Địa điểm được cung cấp tạm thời từ Mapbox.',
            tags: ['Mapbox'],
            price: selectedMapboxPoi.price ?? 0,
            ...(selectedMapboxPoi.rating !== undefined ? { rating: selectedMapboxPoi.rating } : {}),
            ...(selectedMapboxPoi.reviewCount !== undefined
              ? { reviewCount: selectedMapboxPoi.reviewCount }
              : {}),
            ...(selectedMapboxPoi.openingHours
              ? { openingHours: selectedMapboxPoi.openingHours }
              : {}),
            ...(selectedMapboxPoi.image ? { image: selectedMapboxPoi.image } : {}),
            lat: selectedMapboxPoi.lat,
            lng: selectedMapboxPoi.lng,
          }
        : null,
    [city, selectedMapboxPoi],
  )
  const selectedFeatureId = selectedMapboxPoi?.id ?? selectedPlaceId

  const cancelHoverClose = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }

  const scheduleHoverClose = () => {
    cancelHoverClose()
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredPoiId(null)
    }, 350)
  }
  const scheduleHoverCloseEvent = useEffectEvent(scheduleHoverClose)

  const projectPointForCard = useEffectEvent((coords: Coordinates, offsetY = 26) => {
    const map = mapRef.current
    const box = wrapperRef.current
    if (!map || !box) return { x: 180, y: 180 }
    const projected = map.project(coords)
    const width = box.clientWidth || 360
    const height = box.clientHeight || 420
    return {
      x: Math.max(146, Math.min(width - 146, projected.x)),
      y: Math.max(150, Math.min(height - 32, projected.y - offsetY)),
    }
  })

  const openPoiHover = useEffectEvent((placeId: string) => {
    cancelHoverClose()
    if (placeId === hoveredPoiId) return
    const place = visiblePlaces.find(item => item.id === placeId)
    if (!place) return
    setHoveredPoiId(place.id)
    setHoverCardPos(projectPointForCard([place.lng, place.lat], 20))
  })

  const syncHoverCardPosition = useEffectEvent(() => {
    if (!hoveredPoiId) return
    const place = visiblePlaces.find(item => item.id === hoveredPoiId)
    if (!place) {
      setHoveredPoiId(null)
      return
    }
    setHoverCardPos(projectPointForCard([place.lng, place.lat], 20))
  })

  useEffect(() => {
    return () => cancelHoverClose()
  }, [])

  const resolveAddressAndAddCustomStop = async (
    coords: Coordinates,
    suggestedName?: string,
    existingAddress?: string,
  ) => {
    let finalAddress = existingAddress?.trim() || ''
    let finalName = suggestedName?.trim() || ''
    if (!finalAddress && token) {
      setResolvingPickedAddress(true)
      try {
        const reversed = await reverseGeocodeMapboxAddress(coords, token)
        if (reversed) {
          finalAddress = reversed.address
          if (!finalName) finalName = reversed.name
        }
      } catch {
        // Keep editable fallback when reverse geocoding is unavailable
      } finally {
        setResolvingPickedAddress(false)
      }
    }
    onMapClick(coords, finalName || 'Điểm dừng tùy chỉnh', finalAddress || undefined)
  }

  const handleAddHoverOrMapPlace = (place: MapPlacePoint) => {
    setHoveredPoiId(null)
    if (place.source === 'MAPBOX') {
      void resolveAddressAndAddCustomStop([place.lng, place.lat], place.name, place.address ?? undefined)
      return
    }
    onAddSelectedPlace({
      id: place.id,
      name: place.name,
      city: place.city ?? city,
      region: place.address ?? place.city ?? city,
      category: place.categoryName ?? 'Điểm tham quan',
      description: place.description ?? '',
      tags: [],
      price: place.price ?? 0,
      rating: place.rating,
      reviewCount: place.reviewCount,
      estimatedVisitDurationMinutes: place.estimatedVisitDurationMinutes ?? undefined,
      openingHours: place.openingHours ?? undefined,
      image: place.image ?? undefined,
      lat: place.lat,
      lng: place.lng,
    })
  }

  const chooseMapPoint = (placeId: string) => {
    const place = visiblePlaces.find(item => item.id === placeId)
    if (!place) {
      onChoosePlaceId(placeId)
      return
    }
    setHoveredPoiId(null)
    setSelectedMapboxResult(null)
    searchMarkerRef.current?.remove()
    searchMarkerRef.current = null
    if (place.source === 'MAPBOX') {
      setSelectedMapboxPoi(place)
      onCloseSelectedPlace()
      return
    }
    setSelectedMapboxPoi(null)
    onChoosePlaceId(place.id)
  }
  const chooseMapPointEvent = useEffectEvent(chooseMapPoint)

  // Local viewport substring filter + full-city Web DB search results (deduplicated)
  const effectiveDbSearchResults = useMemo(
    () => (!isMock && searchOpen && searchQuery.trim().length >= 2 ? dbSearchResults : []),
    [dbSearchResults, searchOpen, searchQuery],
  )
  const effectiveDbSearching = !isMock && searchOpen && searchQuery.trim().length >= 2 && dbSearching

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
    if (!query) return []
    const viewportMatches = visiblePlaces.filter(place => {
      const searchable = `${place.name} ${place.categoryName ?? ''} ${place.address ?? ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase()
      return searchable.includes(query)
    })
    const merged = new Map<string, MapPlacePoint>()
    for (const item of effectiveDbSearchResults) merged.set(item.id, item)
    for (const item of viewportMatches) {
      if (!merged.has(item.id)) merged.set(item.id, item)
    }
    return [...merged.values()].slice(0, 7)
  }, [effectiveDbSearchResults, visiblePlaces, searchQuery])

  const chooseSearchResult = useCallback(
    (place: MapPlacePoint) => {
      const point: Coordinates = [place.lng, place.lat]
      searchMarkerRef.current?.remove()
      searchMarkerRef.current = null
      setSelectedMapboxResult(null)
      setSearchQuery(place.name)
      setSearchOpen(false)
      mapRef.current?.flyTo({ center: point, zoom: 15, duration: 700 })
      if (place.source === 'MAPBOX') {
        setSelectedMapboxPoi(place)
        onCloseSelectedPlace()
      } else {
        setSelectedMapboxPoi(null)
        onChoosePlaceId(place.id)
      }
      const stop = stops.find(item => item.placeId === place.id)
      if (stop) onSelectStop(stop.id)
    },
    [onChoosePlaceId, onCloseSelectedPlace, onSelectStop, stops],
  )

  const chooseMapboxResult = (result: MapboxGeocodingResult) => {
    const map = mapRef.current
    if (!map) return
    setSelectedMapboxSearchText(searchQuery.trim() || result.name)
    setSearchQuery(result.name)
    setSearchOpen(false)
    setMapboxResults([])
    setMapboxSearchError('')
    setSelectedMapboxResult(result)
    setSelectedMapboxPoi(null)
    onCloseSelectedPlace()
    map.flyTo({ center: result.coordinates, zoom: 15, duration: 700 })
    searchMarkerRef.current?.remove()
    searchMarkerRef.current = new mapboxgl.Marker({ color: '#D97706' })
      .setLngLat(result.coordinates)
      .addTo(map)
  }

  const clearPickedPoint = () => {
    pickedCoordinatesRef.current = null
    pickedMarkerRef.current?.remove()
    pickedMarkerRef.current = null
    setPickedPoint(null)
  }

  const openPickedPoint = useEffectEvent((coords: Coordinates) => {
    const map = mapRef.current
    if (!map) return
    setHoveredPoiId(null)
    pickedCoordinatesRef.current = coords
    pickedMarkerRef.current?.remove()
    pickedMarkerRef.current = new mapboxgl.Marker({ color: '#EA580C' })
      .setLngLat(coords)
      .addTo(map)
    const pos = projectPointForCard(coords, 36)
    setPickedPoint({ coordinates: coords, ...pos })
  })

  const syncPickedPointPosition = useEffectEvent(() => {
    const coords = pickedCoordinatesRef.current
    if (!coords) return
    const pos = projectPointForCard(coords, 36)
    setPickedPoint({ coordinates: coords, ...pos })
  })

  const startCustomStopPin = () => {
    pendingCustomStopNameRef.current = selectedMapboxSearchText
    setSelectingCustomStop(true)
    setPermanentSearchError('')
  }

  const addSelectedMapboxResultAsStop = async () => {
    if (!token || !selectedMapboxResult || resolvingPermanentSearch) return
    setResolvingPermanentSearch(true)
    setPermanentSearchError('')
    try {
      const result = await searchPermanentMapboxAddress(
        selectedMapboxSearchText || selectedMapboxResult.name,
        token,
        selectedMapboxResult.coordinates,
        new AbortController().signal,
      )
      if (!result) {
        setPermanentSearchError('Mapbox không trả về địa chỉ có thể lưu. Bạn có thể ghim vị trí và nhập tên, địa chỉ thủ công.')
        return
      }
      setSelectedMapboxResult(null)
      setSearchQuery(result.name)
      searchMarkerRef.current?.setLngLat(result.coordinates)
      mapRef.current?.flyTo({ center: result.coordinates, zoom: 15, duration: 500 })
      onMapClick(result.coordinates, result.name, result.address)
    } catch (error) {
      const status = error instanceof MapboxGeocodingError ? error.status : null
      setPermanentSearchError(status === 401 || status === 403
        ? 'Mapbox từ chối yêu cầu lưu vĩnh viễn. Kiểm tra quyền Geocoding và billing; bạn vẫn có thể ghim rồi nhập tên, địa chỉ thủ công.'
        : status === 429
          ? 'Mapbox đang giới hạn yêu cầu lưu vĩnh viễn (HTTP 429). Bạn vẫn có thể ghim rồi nhập tên, địa chỉ thủ công.'
          : 'Chưa xác nhận được tên và địa chỉ để lưu. Bạn vẫn có thể ghim rồi nhập thông tin thủ công.')
    } finally {
      setResolvingPermanentSearch(false)
    }
  }

  const initialCenter = useMemo<Coordinates>(() => itineraryMapCenter(city), [city])
  const mapInitialCenterRef = useRef(initialCenter)

  const dayStops = useMemo(
    () => stops.filter(stop => stopOverlapsDay(stop, activeDay)),
    [activeDay, stops],
  )
  const liveTarget = useMemo(
    () => nextLiveStop(stops, activeDay, completedStopIds, activeStopId),
    [activeDay, activeStopId, completedStopIds, stops],
  )
  const liveTargetPoint = liveTarget ? stopCoordinates(liveTarget) : null
  const liveDistance = liveLocation && liveTargetPoint
    ? distanceKm(liveLocation.coordinates, liveTargetPoint)
    : null

  // Full-city Web DB POI search (0 Mapbox requests)
  useEffect(() => {
    const query = searchQuery.trim()
    if (isMock || !searchOpen || query.length < 2) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      setDbSearching(true)
      void api
        .publicPlaces({
          search: query,
          city: city || undefined,
          limit: 7,
          page: 1,
          sortBy: 'averageRating',
          sortOrder: 'DESC',
        })
        .then(page => {
          if (cancelled) return
          const mapped = page.data
            .map(destinationToMapPoint)
            .filter((item): item is MapPlacePoint => item !== null)
          setDbSearchResults(mapped)
        })
        .catch(() => {
          if (!cancelled) setDbSearchResults([])
        })
        .finally(() => {
          if (!cancelled) setDbSearching(false)
        })
    }, 300)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [city, searchOpen, searchQuery])

  // Mapbox forward geocoding for addresses/streets
  useEffect(() => {
    const query = searchQuery.trim()
    if (!token || !searchOpen || query.length < 3) return

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const center = mapRef.current?.getCenter()
      const proximity: [number, number] = center ? [center.lng, center.lat] : initialCenter
      setMapboxSearching(true)
      setMapboxSearchError('')
      void searchMapboxAddresses(query, token, proximity, controller.signal)
        .then(setMapboxResults)
        .catch(error => {
          if (controller.signal.aborted) return
          setMapboxResults([])
          setMapboxSearchError(error instanceof Error ? error.message : 'Không thể tìm địa chỉ trên Mapbox.')
        })
        .finally(() => {
          if (!controller.signal.aborted) setMapboxSearching(false)
        })
    }, 450)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [searchQuery, searchOpen, initialCenter, token])

  useEffect(() => {
    if (!token || !containerRef.current) return
    containerRef.current.replaceChildren()
    let map: MapboxMap
    try {
      map = new mapboxgl.Map({
        locale: mapboxLocaleVi,
        accessToken: token,
        container: containerRef.current,
        style: 'mapbox://styles/mapbox/streets-v12',
        center: mapInitialCenterRef.current,
        zoom: 11,
        cooperativeGestures: true,
        doubleClickZoom: false,
      })
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMapError('Không thể khởi tạo bản đồ. Kiểm tra Mapbox access token.')
      return
    }
    mapRef.current = map
    const captureViewport = () => {
      const bounds = map.getBounds()
      const round = (value: number) => Number(value.toFixed(5))
      setViewport({
        bbox: [round(bounds.getWest()), round(bounds.getSouth()), round(bounds.getEast()), round(bounds.getNorth())],
        zoom: Math.max(0, Math.min(22, Math.floor(map.getZoom()))),
      })
    }
    const scheduleViewport = () => {
      if (viewportTimerRef.current !== null) window.clearTimeout(viewportTimerRef.current)
      viewportTimerRef.current = window.setTimeout(captureViewport, 300)
    }
    const loadTimer = window.setTimeout(() => {
      if (!map.loaded()) setMapError('Bản đồ tải quá lâu. Kiểm tra kết nối mạng, quyền token Mapbox và WebGL của trình duyệt.')
    }, 12000)
    const resizeObserver = new ResizeObserver(() => map.resize())
    resizeObserver.observe(containerRef.current)
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    let loaded = false
    map.on('load', () => {
      loaded = true
      window.clearTimeout(loadTimer)
      setMapError('')
      map.resize()
      registerPoiPinIcons(map)

      // Route polylines drawn beneath POI pins and numbered stopover markers
      map.addSource('itinerary-routes', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
      map.addLayer({
        id: 'itinerary-routes-casing',
        type: 'line',
        source: 'itinerary-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['case', ['get', 'active'], 7.5, 5.5],
          'line-opacity': 0.9,
        },
      })
      map.addLayer({
        id: 'itinerary-routes-line',
        type: 'line',
        source: 'itinerary-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['get', 'active'], 4.5, 3],
          'line-opacity': ['case', ['get', 'active'], 0.95, 0.72],
        },
      })

      // No clustering: use Google Maps-style progressive collision detection via symbol-sort-key
      map.addSource('discovery-places', {
        type: 'geojson',
        data: emptyMapPlaces,
      })
      map.addLayer({
        id: 'place-points',
        type: 'symbol',
        source: 'discovery-places',
        layout: {
          'icon-image': ['case', ['get', 'selected'], 'poi-pin-selected', 'poi-pin-default'],
          'icon-size': [
            'interpolate', ['linear'], ['zoom'],
            9, 0.72,
            13, 0.92,
            16, 1.08,
          ],
          'icon-anchor': 'bottom',
          'icon-allow-overlap': false,
          'icon-padding': 4,
          'symbol-sort-key': ['get', 'sortKey'],
          'text-field': ['step', ['zoom'], '', 12, ['get', 'name']],
          'text-size': 11,
          'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
          'text-offset': [0, 0.35],
          'text-anchor': 'top',
          'text-max-width': 10,
          'text-optional': true,
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': '#1E3A5F',
          'text-halo-color': '#FFFFFF',
          'text-halo-width': 1.5,
        },
      })

      map.on('click', 'place-points', event => {
        const placeId = event.features?.[0]?.properties?.id as string | undefined
        if (placeId) chooseMapPointEvent(placeId)
      })
      map.on('mouseenter', 'place-points', event => {
        map.getCanvas().style.cursor = 'pointer'
        const placeId = event.features?.[0]?.properties?.id as string | undefined
        if (placeId) openPoiHover(placeId)
      })
      map.on('mousemove', 'place-points', event => {
        const placeId = event.features?.[0]?.properties?.id as string | undefined
        if (placeId) openPoiHover(placeId)
      })
      map.on('mouseleave', 'place-points', () => {
        map.getCanvas().style.cursor = ''
        scheduleHoverCloseEvent()
      })

      captureViewport()
      setMapReady(true)
    })

    map.on('dragstart', () => {
      setHoveredPoiId(null)
    })
    map.on('move', () => {
      syncPickedPointPosition()
      syncHoverCardPosition()
    })
    map.on('moveend', scheduleViewport)
    map.on('error', event => {
      if (loaded) {
        console.warn('Mapbox non-fatal map error:', event.error)
        return
      }
      window.clearTimeout(loadTimer)
      console.error('Mapbox map initialization error:', event.error)
      setMapError('Mapbox không tải được bản đồ. Kiểm tra quyền truy cập token, kết nối mạng và WebGL.')
    })
    map.on('dblclick', event => {
      if (map.queryRenderedFeatures(event.point, { layers: ['place-points'] }).length) return
      event.preventDefault()
      setSearchOpen(false)
      openPickedPoint([event.lngLat.lng, event.lngLat.lat])
    })
    map.on('click', event => {
      if (map.queryRenderedFeatures(event.point, { layers: ['place-points'] }).length) return
      const customStopName = pendingCustomStopNameRef.current
      if (customStopName) {
        pendingCustomStopNameRef.current = null
        setSelectingCustomStop(false)
        setSelectedMapboxResult(null)
        onMapClickEvent([event.lngLat.lng, event.lngLat.lat], customStopName)
      }
    })
    requestAnimationFrame(() => map.resize())
    return () => {
      window.clearTimeout(loadTimer)
      if (viewportTimerRef.current !== null) window.clearTimeout(viewportTimerRef.current)
      resizeObserver.disconnect()
      stopMarkersRef.current.forEach(marker => marker.remove())
      stopMarkersRef.current = []
      searchMarkerRef.current?.remove()
      searchMarkerRef.current = null
      pickedMarkerRef.current?.remove()
      pickedMarkerRef.current = null
      liveLocationMarkerRef.current?.remove()
      liveLocationMarkerRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [token])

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
  }, [mapReady, renderedRouteDays])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const source = map.getSource('discovery-places') as GeoJSONSource | undefined
    source?.setData(mapPlacesToGeoJson(visiblePlaces, selectedFeatureId))
  }, [mapReady, selectedFeatureId, visiblePlaces])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    stopMarkersRef.current.forEach(marker => marker.remove())
    stopMarkersRef.current = []

    stops.filter(stop => Number.isFinite(stop.lat) && Number.isFinite(stop.lng)).forEach(stop => {
      const dayStopIndex = dayStops.findIndex(dayStop => dayStop.id === stop.id)
      const isOtherDay = dayStopIndex === -1
      const markerElement = document.createElement('button')
      markerElement.type = 'button'
      markerElement.className = [
        'itinerary-map-marker',
        'itinerary-map-marker-stop',
        activeStopId === stop.id ? 'is-active' : '',
        isOtherDay ? 'is-other-day' : '',
      ].filter(Boolean).join(' ')
      markerElement.setAttribute('aria-label', `Điểm dừng: ${stop.name}`)
      markerElement.title = stop.name
      const markerLabel = document.createElement('span')
      markerLabel.textContent = isOtherDay ? '•' : String(dayStopIndex + 1)
      markerElement.append(markerLabel)
      markerElement.addEventListener('click', event => {
        event.stopPropagation()
        onSelectStopEvent(stop.id)
      })
      stopMarkersRef.current.push(
        new mapboxgl.Marker({ element: markerElement, anchor: 'bottom' })
          .setLngLat([stop.lng!, stop.lat!])
          .addTo(map),
      )
    })

    const allStopCoordinates = stops.flatMap(stop => {
      const point = stopCoordinates(stop)
      return point ? [point] : []
    })

    if (!fittedInitialStopsRef.current && allStopCoordinates.length) {
      fittedInitialStopsRef.current = true
      if (allStopCoordinates.length === 1) {
        map.flyTo({ center: allStopCoordinates[0], zoom: 13.5, duration: 700 })
      } else {
        const bounds = new mapboxgl.LngLatBounds()
        allStopCoordinates.forEach(point => bounds.extend(point))
        map.fitBounds(bounds, { padding: 64, maxZoom: 13.5, duration: 700 })
      }
    }
  }, [activeStopId, dayStops, stops, mapReady])

  useEffect(() => {
    if (!activeStopId) return
    const stop = stops.find(item => item.id === activeStopId)
    const point = stop ? stopCoordinates(stop) : null
    if (point) mapRef.current?.flyTo({ center: point, zoom: 14, duration: 700 })
  }, [activeStopId, stops])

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
  }, [liveTracking])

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
  }, [liveLocation, mapReady])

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

  const completedDayStops = dayStops.filter(stop => completedStopIds.includes(stop.id)).length
  const hoveredPlace = hoveredPoiId
    ? visiblePlaces.find(item => item.id === hoveredPoiId) ?? null
    : null

  if (!token) {
    return (
      <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
        <h2 className="text-lg font-semibold text-[#1E3A5F]">Cần cấu hình Mapbox</h2>
        <p className="mt-2 max-w-sm text-sm leading-6 text-slate-600">
          Thêm <code className="rounded bg-white px-1.5 py-1">VITE_MAPBOX_ACCESS_TOKEN</code> vào{' '}
          <code className="rounded bg-white px-1.5 py-1">fe/.env</code>, sau đó khởi động lại frontend.
        </p>
      </div>
    )
  }

  return (
    <div
      ref={wrapperRef}
      className="relative h-[72vh] min-h-[420px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 lg:h-full"
    >
      <div ref={containerRef} className="h-full w-full" aria-label={`Bản đồ lịch trình tại ${city}`} />
      <div
        className="absolute left-3 right-14 top-3 z-20 max-w-lg"
        onBlur={event => {
          const target = event.relatedTarget
          if (!(target instanceof Node) || !event.currentTarget.contains(target)) {
            setSearchOpen(false)
          }
        }}
      >
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-3 top-3.5 text-slate-500" />
          <input
            value={searchQuery}
            onChange={event => {
              const nextValue = event.target.value
              setSearchQuery(nextValue)
              setSearchOpen(true)
              if (nextValue.trim().length < 2) {
                setDbSearchResults([])
                setDbSearching(false)
              }
              setMapboxResults([])
              setMapboxSearchError('')
              setMapboxSearching(false)
              setSelectedMapboxResult(null)
              searchMarkerRef.current?.remove()
              searchMarkerRef.current = null
            }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={event => {
              if (event.key === 'Escape') setSearchOpen(false)
              if (event.key === 'Enter' && searchResults[0]) {
                event.preventDefault()
                chooseSearchResult(searchResults[0])
              }
            }}
            placeholder="Tìm điểm đến trong danh mục hoặc địa chỉ trên bản đồ"
            aria-label="Tìm địa điểm trên bản đồ"
            aria-autocomplete="list"
            aria-controls="itinerary-map-search-results"
            aria-expanded={searchOpen && Boolean(searchQuery.trim())}
            name="itinerary-map-search"
            role="combobox"
            className="!mt-0 !h-11 !w-full !rounded-xl !border-slate-200 !bg-white/95 !pl-10 !pr-10 shadow-lg"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Xóa nội dung tìm kiếm"
              className="absolute right-3 top-3 rounded p-0.5 text-slate-500 hover:bg-slate-100"
              onClick={() => {
                setSearchQuery('')
                setSearchOpen(true)
                setDbSearchResults([])
                setMapboxResults([])
                setMapboxSearchError('')
                setMapboxSearching(false)
                setSelectedMapboxResult(null)
                searchMarkerRef.current?.remove()
                searchMarkerRef.current = null
              }}
            >
              <X size={17} />
            </button>
          )}
        </div>
        {placeOptions.data?.categories.length ? (
          <div
            aria-label="Lọc loại địa điểm"
            className="mt-2 flex max-w-full flex-nowrap gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white/95 p-2 shadow-lg backdrop-blur [scrollbar-width:thin]"
          >
            {placeOptions.data.categories.map(category => {
              const active = selectedCategories.includes(category.code)
              return (
                <button
                  key={category.code}
                  type="button"
                  aria-pressed={active}
                  className={
                    'shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ' +
                    (active
                      ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-[#1E3A5F] hover:text-[#1E3A5F]')
                  }
                  onClick={() => setSelectedCategories(current => toggleCategory(current, category.code))}
                >
                  {category.name}
                </button>
              )
            })}
            {selectedCategories.length > 0 && (
              <button
                type="button"
                className="shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
                onClick={() => setSelectedCategories([])}
              >
                Xóa lọc
              </button>
            )}
          </div>
        ) : null}

        {searchOpen && searchQuery.trim() && (
          <div
            id="itinerary-map-search-results"
            role="listbox"
            className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <p className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Địa điểm trong danh mục · {city}
            </p>
            {effectiveDbSearching && searchResults.length === 0 ? (
              <p className="px-4 py-3 text-sm text-slate-500">Đang tìm địa điểm trong danh mục...</p>
            ) : searchResults.length > 0 ? (
              searchResults.map(place => (
                <SearchPlaceOption key={place.id} place={place} onSelect={chooseSearchResult} />
              ))
            ) : (
              <p className="px-4 py-2.5 text-xs text-slate-500">
                Không tìm thấy địa điểm khớp tên trong danh mục {city}.
              </p>
            )}

            <>
              <p className="border-y border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Địa chỉ và khu vực · Mapbox
              </p>
              {searchQuery.trim().length < 3 && (
                <p className="px-4 py-3 text-sm text-slate-500">
                  Nhập thêm {3 - searchQuery.trim().length} ký tự để tìm địa chỉ và khu vực trên Mapbox.
                </p>
              )}
              {searchQuery.trim().length >= 3 && mapboxSearching && (
                <p className="px-4 py-3 text-sm text-slate-500">Đang tìm địa chỉ...</p>
              )}
              {searchQuery.trim().length >= 3 && !mapboxSearching && mapboxSearchError && (
                <p className="px-4 py-3 text-sm text-amber-700">{mapboxSearchError}</p>
              )}
              {searchQuery.trim().length >= 3 &&
                !mapboxSearching &&
                !mapboxSearchError &&
                mapboxResults.map(result => (
                  <button
                    key={result.id}
                    type="button"
                    role="option"
                    aria-selected="false"
                    className="block w-full border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50"
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => chooseMapboxResult(result)}
                  >
                    <span className="block truncate text-sm font-semibold text-slate-800">
                      {result.name}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">
                      {result.address}
                    </span>
                  </button>
                ))}
              {searchQuery.trim().length >= 3 &&
                !mapboxSearching &&
                !mapboxSearchError &&
                mapboxResults.length === 0 && (
                  <p className="px-4 py-3 text-sm text-slate-500">
                    Mapbox chưa tìm thấy địa chỉ hoặc khu vực phù hợp.
                  </p>
                )}
            </>
          </div>
        )}

        {!searchOpen && (
          <PoiDetailsCard
            key={selectedMapboxDestination?.id ?? selectedPlace?.id ?? 'none'}
            place={selectedMapboxDestination ?? selectedPlace}
            loading={!selectedMapboxDestination && selectedPlaceLoading}
            error={!selectedMapboxDestination ? selectedPlaceError : undefined}
            onAdd={place => {
              if (selectedMapboxPoi) {
                void resolveAddressAndAddCustomStop(
                  [selectedMapboxPoi.lng, selectedMapboxPoi.lat],
                  selectedMapboxPoi.name,
                  selectedMapboxPoi.address ?? undefined,
                )
              } else {
                onAddSelectedPlace(place)
              }
            }}
            onClose={() => {
              setSelectedMapboxPoi(null)
              onCloseSelectedPlace()
            }}
          />
        )}

        {selectedMapboxResult && !selectingCustomStop && (
          <div
            role="status"
            className="mt-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-600 shadow-xl backdrop-blur"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-800">{selectedMapboxResult.name}</p>
                <p className="truncate">{selectedMapboxResult.address}</p>
              </div>
              <button
                type="button"
                aria-label="Đóng địa chỉ Mapbox"
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
                onClick={() => {
                  setSelectedMapboxResult(null)
                  searchMarkerRef.current?.remove()
                  searchMarkerRef.current = null
                }}
              >
                <X size={15} />
              </button>
            </div>
            <button
              type="button"
              disabled={resolvingPermanentSearch}
              className="mt-2 rounded-md bg-[#1E3A5F] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#294e7b] disabled:cursor-wait disabled:opacity-60"
              onClick={() => void addSelectedMapboxResultAsStop()}
            >
              {resolvingPermanentSearch ? 'Đang xác nhận địa điểm…' : 'Thêm làm điểm dừng'}
            </button>
            {permanentSearchError && (
              <>
                <p className="mt-2 text-amber-800">{permanentSearchError}</p>
                <button
                  type="button"
                  className="mt-1 font-semibold text-[#1E3A5F] hover:underline"
                  onClick={startCustomStopPin}
                >
                  Ghim thủ công và nhập thông tin
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {renderedRouteDays.length > 0 && (
        <div className="absolute bottom-4 right-3 z-20 max-w-[260px] rounded-xl border border-slate-200 bg-white/95 p-2.5 text-xs shadow-lg backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#1E3A5F]">
              Tuyến đường ({routeDisplayScope === 'all_days' ? 'Toàn bộ' : 'Ngày đang chọn'})
            </span>
            {onChangeRouteDisplayScope && (
              <button
                type="button"
                onClick={() =>
                  onChangeRouteDisplayScope(
                    routeDisplayScope === 'all_days' ? 'active_day' : 'all_days',
                  )
                }
                className="text-[11px] font-semibold text-[#1E3A5F] underline"
              >
                {routeDisplayScope === 'all_days' ? 'Chỉ ngày này' : 'Tất cả ngày'}
              </button>
            )}
          </div>
          <ul className="mt-1.5 space-y-1">
            {renderedRouteDays.map(day => (
              <li key={day.date} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex items-center gap-1.5 truncate text-slate-700">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: day.color }}
                  />
                  <span>Ngày {day.dayIndex + 1}</span>
                </span>
                <span className="shrink-0 font-medium text-slate-800">
                  {formatRoutingSummaryLine(day.totalDistanceKm, day.totalTravelMinutes)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="absolute right-3 top-28 z-20 w-[min(20rem,calc(100%-1.5rem))]">
        {!liveTracking ? (
          <button
            type="button"
            className="ml-auto flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 text-sm font-semibold text-[#1E3A5F] shadow-lg hover:bg-white"
            onClick={startLiveTracking}
          >
            <Navigation size={16} />
            Theo dõi trực tiếp
          </button>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-sm shadow-xl backdrop-blur">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-[#1E3A5F]">Đang theo dõi vị trí</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {completedDayStops}/{dayStops.length} điểm của ngày đã hoàn thành
                </p>
              </div>
              <button
                type="button"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Dừng theo dõi vị trí"
                title="Dừng theo dõi"
                onClick={stopLiveTracking}
              >
                <Square size={15} />
              </button>
            </div>
            {liveTarget ? (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <p className="text-xs text-slate-500">Điểm tiếp theo</p>
                <button
                  type="button"
                  className="mt-0.5 block max-w-full truncate text-left font-semibold text-slate-800 hover:underline"
                  onClick={() => onSelectStop(liveTarget.id)}
                >
                  {liveTarget.name}
                </button>
                {liveDistance !== null && (
                  <p className="mt-1 text-xs text-slate-600">
                    Cách khoảng{' '}
                    {liveDistance < 1
                      ? `${Math.round(liveDistance * 1000)} m`
                      : `${liveDistance.toFixed(1)} km`}{' '}
                    theo đường thẳng
                  </p>
                )}
                <button
                  type="button"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#294e7b]"
                  onClick={() =>
                    setCompletedStopIds(previous =>
                      previous.includes(liveTarget.id) ? previous : [...previous, liveTarget.id],
                    )
                  }
                >
                  <Check size={13} />
                  Đánh dấu đã đến
                </button>
              </div>
            ) : (
              <p className="mt-3 border-t border-slate-100 pt-3 text-xs font-medium text-emerald-700">
                Đã hoàn thành các điểm dừng của ngày này.
              </p>
            )}
            {liveLocation && (
              <button
                type="button"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A5F] hover:underline"
                onClick={() =>
                  mapRef.current?.flyTo({ center: liveLocation.coordinates, zoom: 15, duration: 500 })
                }
              >
                <LocateFixed size={13} />
                Đưa bản đồ về vị trí của tôi
              </button>
            )}
          </div>
        )}
        {liveLocationError && (
          <div
            role="alert"
            className="mt-2 rounded-lg border border-amber-200 bg-white/95 px-3 py-2 text-xs text-amber-800 shadow"
          >
            {liveLocationError}
          </div>
        )}
      </div>

      {hoveredPlace && hoverCardPos && !pickedPoint && (
        <ItineraryPoiHoverCard
          key={hoveredPlace.id}
          place={hoveredPlace}
          city={city}
          position={hoverCardPos}
          onMouseEnter={cancelHoverClose}
          onMouseLeave={scheduleHoverClose}
          onAdd={handleAddHoverOrMapPlace}
          onClose={() => setHoveredPoiId(null)}
        />
      )}

      {pickedPoint && (
        <div
          role="dialog"
          aria-label="Thêm điểm dừng tại vị trí đã chọn"
          style={{ left: `${pickedPoint.x}px`, top: `${pickedPoint.y}px` }}
          className="absolute z-30 w-[260px] -translate-x-1/2 -translate-y-full rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1E3A5F]">Thêm điểm dừng vào lịch trình</p>
              <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                {pickedPoint.coordinates[1].toFixed(5)}, {pickedPoint.coordinates[0].toFixed(5)}
              </p>
            </div>
            <button
              type="button"
              aria-label="Đóng popover thêm điểm dừng"
              onClick={clearPickedPoint}
              className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X size={14} />
            </button>
          </div>
          <p className="mt-1.5 text-[11px] leading-4 text-slate-600">
            Tự động gợi ý địa chỉ (nếu Mapbox hỗ trợ) và mở khung chỉnh sửa điểm dừng.
          </p>
          <div className="mt-2.5 flex items-center justify-end gap-1.5">
            <button
              type="button"
              disabled={resolvingPickedAddress}
              onClick={clearPickedPoint}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={resolvingPickedAddress}
              onClick={() => {
                const coords = pickedPoint.coordinates
                clearPickedPoint()
                void resolveAddressAndAddCustomStop(coords)
              }}
              className="rounded-lg bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#294E7B] disabled:opacity-60"
            >
              {resolvingPickedAddress ? 'Đang lấy địa chỉ...' : 'Thêm điểm dừng'}
            </button>
          </div>
        </div>
      )}

      {!mapReady && !mapError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-100/70 text-sm text-slate-600">
          Đang tải bản đồ...
        </div>
      )}
      {mapReady && mapPois.isFetching && (
        <div className="pointer-events-none absolute bottom-14 left-3 z-10 rounded-lg bg-white/95 px-3 py-2 text-xs text-slate-600 shadow">
          Đang cập nhật địa điểm trong khung bản đồ…
        </div>
      )}
      {mapReady && mapPois.error && (
        <div
          role="alert"
          className="absolute bottom-14 left-3 z-10 rounded-lg border border-red-200 bg-white/95 px-3 py-2 text-xs text-red-700 shadow"
        >
          Không thể tải địa điểm trên bản đồ.
        </div>
      )}
      {mapError && (
        <div
          role="alert"
          className="absolute left-4 right-16 top-[4.5rem] z-10 max-w-xl rounded-xl border border-red-200 bg-white/95 p-4 text-sm text-red-700 shadow"
        >
          {mapError}
        </div>
      )}
      {selectingCustomStop && (
        <div
          role="status"
          className="absolute bottom-14 left-3 z-10 max-w-[min(90%,28rem)] rounded-lg bg-white/95 px-3 py-2 text-sm text-slate-700 shadow"
        >
          Bấm vị trí muốn ghim, rồi nhập tên và địa chỉ điểm dừng.
          <button
            type="button"
            className="ml-2 font-semibold text-[#1E3A5F] hover:underline"
            onClick={() => {
              pendingCustomStopNameRef.current = null
              setSelectingCustomStop(false)
            }}
          >
            Hủy
          </button>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-white/95 px-3 py-1.5 text-[11px] text-slate-600 shadow ring-1 ring-slate-200/70 sm:block">
        Rê chuột vào marker xem nhanh · Nhấp đúp bản đồ để thêm điểm dừng · © Mapbox
      </div>
    </div>
  )
}
