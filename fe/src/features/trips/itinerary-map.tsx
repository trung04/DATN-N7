import { useMapboxToken } from '@/lib/use-mapbox-token'
import { mapboxLocaleVi } from '@/lib/mapbox-locale'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import mapboxgl, { type GeoJSONSource, type Map as MapboxMap, type Marker } from 'mapbox-gl'
import { Check, Clock3, LocateFixed, MapPin, Navigation, Search, Sparkles, Square, Star, X } from 'lucide-react'
import 'mapbox-gl/dist/mapbox-gl.css'
import type { Destination, MapPlacePoint, MapPlaceQuery, Stopover } from '@/types/domain'
import { useMapPois, usePublicPlaceOptions } from '@/hooks/data'
import { MapboxGeocodingError, searchMapboxAddresses, searchPermanentMapboxAddress, type MapboxGeocodingResult } from '@/lib/mapbox-geocoding'
import { distanceKm, nextLiveStop } from './itinerary-live-progress'
import { stopOverlapsDay } from './trip-schedule'
import { itineraryMapCenter, mapPlacesToGeoJson, toggleCategory } from './map-place-geojson'


type Coordinates = [number, number]

function stopCoordinates(stop: Stopover): Coordinates | null {
  return Number.isFinite(stop.lat) && Number.isFinite(stop.lng) ? [stop.lng!, stop.lat!] : null
}

const emptyMapPlaces = mapPlacesToGeoJson([])

export function PoiDetailsCard({ place, loading, error, onAdd, onClose }: {
  place?: Destination | null
  loading?: boolean
  error?: string
  onAdd: (place: Destination) => void
  onClose: () => void
}) {
  if (!loading && !error && !place) return null
  return <section aria-label="Chi tiết địa điểm đang chọn" className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-xl backdrop-blur max-sm:fixed max-sm:bottom-3 max-sm:left-3 max-sm:right-3 max-sm:z-30 max-sm:mt-0">
    {loading && <div role="status" className="p-4 text-sm text-slate-600">Đang tải chi tiết địa điểm…</div>}
    {error && <div role="alert" className="p-4 text-sm text-red-700">{error}</div>}
    {place && <>
      <div className="flex gap-3 p-3">
        {place.image ? <img src={place.image} alt="" className="h-20 w-24 shrink-0 rounded-lg object-cover" /> : <div className="grid h-20 w-24 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700"><MapPin size={25} /></div>}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><p className="truncate font-bold text-[#172033]">{place.name}</p><p className="mt-0.5 truncate text-xs text-slate-500">{place.region || place.city}</p></div>
            <button type="button" className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100" aria-label="Đóng chi tiết địa điểm" onClick={onClose}><X size={16} /></button>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
            {place.rating !== undefined && <span className="inline-flex items-center gap-1 font-semibold text-amber-700"><Star size={13} fill="currentColor" />{place.rating.toFixed(1)}{place.reviewCount !== undefined ? ` (${place.reviewCount})` : ''}</span>}
            {place.estimatedVisitDurationMinutes !== undefined && <span className="inline-flex items-center gap-1"><Clock3 size={13} />Khoảng {place.estimatedVisitDurationMinutes} phút</span>}
            <span className="inline-flex items-center gap-1"><Sparkles size={13} />{place.category}</span>
          </div>
        </div>
      </div>
      {(place.description || place.openingHours || place.price > 0) && <div className="border-t border-slate-100 px-3 py-2.5 text-xs text-slate-600">
        {place.description && <p className="line-clamp-2 leading-5">{place.description}</p>}
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
          {place.openingHours && <span><strong>Giờ mở cửa:</strong> {place.openingHours}</span>}
          {place.price > 0 && <span><strong>Giá tham khảo:</strong> {new Intl.NumberFormat('vi-VN').format(place.price)} ₫</span>}
        </div>
      </div>}
      <div className="border-t border-slate-100 p-3"><button type="button" className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-3 py-2 text-sm font-semibold text-white hover:bg-[#294e7b]" onClick={() => onAdd(place)}>Thêm vào lịch trình</button></div>
    </>}
  </section>
}

export function ItineraryMap({
  city,
  stops,
  activeDay,
  activeStopId,
  selectedPlaceId,
  selectedPlace,
  selectedPlaceLoading,
  selectedPlaceError,
  onMapClick,
  onChoosePlaceId,
  onSelectStop,
  onAddSelectedPlace,
  onCloseSelectedPlace,
}: {
  city: string
  stops: Stopover[]
  activeDay: string
  activeStopId?: string
  selectedPlaceId?: string
  selectedPlace?: Destination | null
  selectedPlaceLoading?: boolean
  selectedPlaceError?: string
  onMapClick: (point: Coordinates, customStopName?: string, customStopAddress?: string) => void
  onChoosePlaceId: (placeId: string) => void
  onSelectStop: (stopId: string) => void
  onAddSelectedPlace: (place: Destination) => void
  onCloseSelectedPlace: () => void
}) {
  const token = useMapboxToken()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapboxMap | null>(null)
  const stopMarkersRef = useRef<Marker[]>([])
  const searchMarkerRef = useRef<Marker | null>(null)
  const liveLocationMarkerRef = useRef<Marker | null>(null)
  const centeredOnLiveLocationRef = useRef(false)
  const fittedInitialStopsRef = useRef(false)
  const viewportTimerRef = useRef<number | null>(null)
  const selectedFeatureIdRef = useRef<string | null>(null)
  const pendingCustomStopNameRef = useRef<string | null>(null)
  const onMapClickEvent = useEffectEvent(onMapClick)
  const onSelectStopEvent = useEffectEvent(onSelectStop)
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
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
  const mapQuery = useMemo<MapPlaceQuery | null>(() => viewport ? { ...viewport, categoryCodes: selectedCategories, view: 'card' } : null, [selectedCategories, viewport])
  const mapPois = useMapPois(mapQuery, token)
  const visiblePlaces = useMemo(() => mapPois.data?.data ?? [], [mapPois.data?.data])
  const selectedMapboxDestination = useMemo<Destination | null>(() => selectedMapboxPoi ? {
    id: selectedMapboxPoi.id,
    name: selectedMapboxPoi.name,
    city: selectedMapboxPoi.city ?? city,
    region: selectedMapboxPoi.address ?? selectedMapboxPoi.city ?? city,
    category: selectedMapboxPoi.categoryName ?? 'Địa điểm Mapbox',
    description: selectedMapboxPoi.description ?? 'Địa điểm được cung cấp tạm thời từ Mapbox.',
    tags: ['Mapbox'],
    price: selectedMapboxPoi.price ?? 0,
    ...(selectedMapboxPoi.rating !== undefined ? { rating: selectedMapboxPoi.rating } : {}),
    ...(selectedMapboxPoi.reviewCount !== undefined ? { reviewCount: selectedMapboxPoi.reviewCount } : {}),
    ...(selectedMapboxPoi.openingHours ? { openingHours: selectedMapboxPoi.openingHours } : {}),
    ...(selectedMapboxPoi.image ? { image: selectedMapboxPoi.image } : {}),
    lat: selectedMapboxPoi.lat,
    lng: selectedMapboxPoi.lng,
  } : null, [city, selectedMapboxPoi])
  const selectedFeatureId = selectedMapboxPoi?.id ?? selectedPlaceId
  const chooseMapPoint = (placeId: string) => {
    const place = visiblePlaces.find(item => item.id === placeId)
    if (!place) return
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

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
    if (!query) return []
    return visiblePlaces.filter(place => {
      const searchable = `${place.name} ${place.categoryName ?? ''}`
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
      return searchable.includes(query)
    }).slice(0, 7)
  }, [visiblePlaces, searchQuery])

  const chooseSearchResult = (place: MapPlacePoint) => {
    const point: Coordinates = [place.lng, place.lat]
    searchMarkerRef.current?.remove()
    searchMarkerRef.current = null
    setSelectedMapboxResult(null)
    setSearchQuery(place.name)
    setSearchOpen(false)
    mapRef.current?.flyTo({ center: point, zoom: 15, duration: 700 })
    chooseMapPoint(place.id)
    const stop = stops.find(item => item.placeId === place.id)
    if (stop) onSelectStop(stop.id)
  }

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

  const initialCenter = useMemo<Coordinates>(() => {
    return itineraryMapCenter(city)
  }, [city])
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

  useEffect(() => {
    const query = searchQuery.trim()
    if (!token || !searchOpen || query.length < 3) return

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const center = mapRef.current?.getCenter()
      const proximity: [number, number] = center
        ? [center.lng, center.lat]
        : initialCenter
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
  }, [searchQuery, searchOpen, initialCenter])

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
        zoom: 10,
        cooperativeGestures: true,
      })
    } catch {
      // Mapbox can fail synchronously before it can emit an error event.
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
      map.addSource('discovery-places', {
        type: 'geojson',
        data: emptyMapPlaces,
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 52,
      })
      map.addLayer({
        id: 'place-clusters',
        type: 'circle',
        source: 'discovery-places',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#6D28D9',
          'circle-radius': ['step', ['get', 'point_count'], 23, 25, 28, 75, 33],
          'circle-stroke-width': 4,
          'circle-stroke-color': '#DDD6FE',
        },
      })
      map.addLayer({
        id: 'place-cluster-count',
        type: 'symbol',
        source: 'discovery-places',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['format', ['get', 'point_count_abbreviated'], { 'font-scale': 1 }, '\nđiểm', { 'font-scale': 0.65 }],
          'text-size': 12,
          'text-line-height': 0.9,
        },
        paint: { 'text-color': '#ffffff' },
      })
      map.addLayer({
        id: 'place-points',
        type: 'circle',
        source: 'discovery-places',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#F59E0B', '#0F766E'],
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            9, ['case', ['boolean', ['feature-state', 'selected'], false], 12, 5],
            15, ['case', ['boolean', ['feature-state', 'selected'], false], 12, 9],
          ],
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'selected'], false], 4, 2],
          'circle-stroke-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#7C2D12', '#ffffff'],
        },
      })
      map.addLayer({
        id: 'place-labels',
        type: 'symbol',
        source: 'discovery-places',
        minzoom: 13,
        filter: ['!', ['has', 'point_count']],
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 11,
          'text-offset': [0, 1.4],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: { 'text-color': '#172033', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
      })
      map.on('click', 'place-clusters', event => {
        const feature = event.features?.[0]
        const clusterId = Number(feature?.properties?.cluster_id)
        if (!feature || !Number.isFinite(clusterId) || feature.geometry.type !== 'Point') return
        const source = map.getSource('discovery-places') as GeoJSONSource
        source.getClusterExpansionZoom(clusterId, (error, zoom) => {
          if (error || zoom === null || feature.geometry.type !== 'Point') return
          map.easeTo({ center: feature.geometry.coordinates as Coordinates, zoom })
        })
      })
      map.on('click', 'place-points', event => {
        const placeId = event.features?.[0]?.properties?.id as string | undefined
        if (placeId) chooseMapPointEvent(placeId)
      })
      for (const layerId of ['place-clusters', 'place-points']) {
        map.on('mouseenter', layerId, () => { map.getCanvas().style.cursor = 'pointer' })
        map.on('mouseleave', layerId, () => { map.getCanvas().style.cursor = '' })
      }
      captureViewport()
      setMapReady(true)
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
    map.on('click', event => {
      if (map.queryRenderedFeatures(event.point, { layers: ['place-clusters', 'place-points'] }).length) return
      const customStopName = pendingCustomStopNameRef.current
      if (customStopName) {
        pendingCustomStopNameRef.current = null
        setSelectingCustomStop(false)
        setSelectedMapboxResult(null)
        onMapClickEvent([event.lngLat.lng, event.lngLat.lat], customStopName)
        return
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
      liveLocationMarkerRef.current?.remove()
      liveLocationMarkerRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const source = map.getSource('discovery-places') as GeoJSONSource | undefined
    source?.setData(mapPlacesToGeoJson(visiblePlaces))
  }, [mapReady, visiblePlaces])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const previousId = selectedFeatureIdRef.current
    if (previousId && previousId !== selectedFeatureId) {
      map.removeFeatureState({ source: 'discovery-places', id: previousId }, 'selected')
    }
    if (selectedFeatureId && visiblePlaces.some(place => place.id === selectedFeatureId)) {
      map.setFeatureState({ source: 'discovery-places', id: selectedFeatureId }, { selected: true })
      selectedFeatureIdRef.current = selectedFeatureId
    } else {
      selectedFeatureIdRef.current = null
    }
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
      stopMarkersRef.current.push(new mapboxgl.Marker({ element: markerElement, anchor: 'bottom' }).setLngLat([stop.lng!, stop.lat!]).addTo(map))
    })

    const allStopCoordinates = stops.flatMap(stop => {
      const point = stopCoordinates(stop)
      return point ? [point] : []
    })

    if (!fittedInitialStopsRef.current && allStopCoordinates.length) {
      fittedInitialStopsRef.current = true
      if (allStopCoordinates.length === 1) map.flyTo({ center: allStopCoordinates[0], zoom: 13, duration: 700 })
      else {
        const bounds = new mapboxgl.LngLatBounds()
        allStopCoordinates.forEach(point => bounds.extend(point))
        map.fitBounds(bounds, { padding: 64, maxZoom: 13, duration: 700 })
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

  if (!token) return <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
    <h2 className="text-lg font-semibold text-[#1E3A5F]">Cần cấu hình Mapbox</h2>
    <p className="mt-2 max-w-sm text-sm leading-6 text-slate-600">Thêm <code className="rounded bg-white px-1.5 py-1">VITE_MAPBOX_ACCESS_TOKEN</code> vào <code className="rounded bg-white px-1.5 py-1">fe/.env</code>, sau đó khởi động lại frontend.</p>
  </div>

  return <div className="relative h-[72vh] min-h-[420px] max-h-[760px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
    <div ref={containerRef} className="h-full w-full" aria-label={`Bản đồ lịch trình tại ${city}`} />
    <div className="absolute left-3 right-14 top-3 z-20 max-w-lg" onBlur={event => { const target = event.relatedTarget; if (!(target instanceof Node) || !event.currentTarget.contains(target)) setSearchOpen(false) }}>
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3 top-3.5 text-slate-500" />
        <input
          value={searchQuery}
          onChange={event => { setSearchQuery(event.target.value); setSearchOpen(true); setMapboxResults([]); setMapboxSearchError(''); setMapboxSearching(false); setSelectedMapboxResult(null); searchMarkerRef.current?.remove(); searchMarkerRef.current = null }}
          onFocus={() => setSearchOpen(true)}
          onKeyDown={event => { if (event.key === 'Escape') setSearchOpen(false); if (event.key === 'Enter' && searchResults[0]) { event.preventDefault(); chooseSearchResult(searchResults[0]) } }}
          placeholder="Tìm điểm đến hoặc địa chỉ trên bản đồ"
          aria-label="Tìm địa điểm trên bản đồ"
          aria-autocomplete="list"
          aria-controls="itinerary-map-search-results"
          aria-expanded={searchOpen && Boolean(searchQuery.trim())}
          name="itinerary-map-search"
          role="combobox"
          className="!mt-0 !h-11 !w-full !rounded-xl !border-slate-200 !bg-white/95 !pl-10 !pr-10 shadow-lg"
        />
        {searchQuery && <button type="button" aria-label="Xóa nội dung tìm kiếm" className="absolute right-3 top-3 rounded p-0.5 text-slate-500 hover:bg-slate-100" onClick={() => { setSearchQuery(''); setSearchOpen(true); setMapboxResults([]); setMapboxSearchError(''); setMapboxSearching(false); setSelectedMapboxResult(null); searchMarkerRef.current?.remove(); searchMarkerRef.current = null }}><X size={17} /></button>}
      </div>
      {placeOptions.data?.categories.length ? <div aria-label="Lọc loại địa điểm" className="mt-2 flex max-w-full flex-nowrap gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white/95 p-2 shadow-lg backdrop-blur [scrollbar-width:thin]">
        {placeOptions.data.categories.map(category => { const active = selectedCategories.includes(category.code); return <button key={category.code} type="button" aria-pressed={active} className={'shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ' + (active ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-[#1E3A5F] hover:text-[#1E3A5F]')} onClick={() => setSelectedCategories(current => toggleCategory(current, category.code))}>{category.name}</button> })}
        {selectedCategories.length > 0 && <button type="button" className="shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100" onClick={() => setSelectedCategories([])}>Xóa lọc</button>}
      </div> : null}
      {searchOpen && searchQuery.trim() && <div id="itinerary-map-search-results" role="listbox" className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        {searchResults.length > 0 && <>
          <p className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Địa điểm trong khung bản đồ</p>
          {searchResults.map(place => <button key={place.id} type="button" role="option" aria-selected="false" className="block w-full border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50" onMouseDown={event => event.preventDefault()} onClick={() => chooseSearchResult(place)}>
            <span className="block truncate text-sm font-semibold text-slate-800">{place.name}</span>
            <span className="mt-0.5 block truncate text-xs text-slate-500">{place.categoryName ?? 'Chưa phân loại'}</span>
          </button>)}
        </>}
        <>
          <p className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Địa chỉ và khu vực · Mapbox</p>
          {searchQuery.trim().length < 3 && <p className="px-4 py-3 text-sm text-slate-500">Nhập thêm {3 - searchQuery.trim().length} ký tự để tìm địa chỉ và khu vực trên Mapbox.</p>}
          {searchQuery.trim().length >= 3 && mapboxSearching && <p className="px-4 py-3 text-sm text-slate-500">Đang tìm địa chỉ...</p>}
          {searchQuery.trim().length >= 3 && !mapboxSearching && mapboxSearchError && <p className="px-4 py-3 text-sm text-amber-700">{mapboxSearchError}</p>}
          {searchQuery.trim().length >= 3 && !mapboxSearching && !mapboxSearchError && mapboxResults.map(result => <button key={result.id} type="button" role="option" aria-selected="false" className="block w-full border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50" onMouseDown={event => event.preventDefault()} onClick={() => chooseMapboxResult(result)}>
            <span className="block truncate text-sm font-semibold text-slate-800">{result.name}</span>
            <span className="mt-0.5 block truncate text-xs text-slate-500">{result.address}</span>
          </button>)}
          {searchQuery.trim().length >= 3 && !mapboxSearching && !mapboxSearchError && mapboxResults.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">Mapbox chưa tìm thấy địa chỉ hoặc khu vực phù hợp.</p>}
        </>
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">Kết quả Mapbox chỉ dùng để xem vị trí trên bản đồ; không tự thêm vào danh mục.</p>
      </div>}
      {!searchOpen && <PoiDetailsCard
        place={selectedMapboxDestination ?? selectedPlace}
        loading={!selectedMapboxDestination && selectedPlaceLoading}
        error={!selectedMapboxDestination ? selectedPlaceError : undefined}
        onAdd={place => {
          if (selectedMapboxPoi) onMapClick([selectedMapboxPoi.lng, selectedMapboxPoi.lat], selectedMapboxPoi.name, selectedMapboxPoi.address ?? undefined)
          else onAddSelectedPlace(place)
        }}
        onClose={() => { setSelectedMapboxPoi(null); onCloseSelectedPlace() }}
      />}
      {selectedMapboxResult && !selectingCustomStop && <div role="status" className="mt-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-600 shadow-xl backdrop-blur"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate font-semibold text-slate-800">{selectedMapboxResult.name}</p><p className="truncate">{selectedMapboxResult.address}</p></div><button type="button" aria-label="Đóng địa chỉ Mapbox" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => { setSelectedMapboxResult(null); searchMarkerRef.current?.remove(); searchMarkerRef.current = null }}><X size={15} /></button></div><button type="button" disabled={resolvingPermanentSearch} className="mt-2 rounded-md bg-[#1E3A5F] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#294e7b] disabled:cursor-wait disabled:opacity-60" onClick={() => void addSelectedMapboxResultAsStop()}>{resolvingPermanentSearch ? 'Đang xác nhận địa điểm…' : 'Thêm làm điểm dừng'}</button>{permanentSearchError && <><p className="mt-2 text-amber-800">{permanentSearchError}</p><button type="button" className="mt-1 font-semibold text-[#1E3A5F] hover:underline" onClick={startCustomStopPin}>Ghim thủ công và nhập thông tin</button></>}</div>}
    </div>
    <div className="absolute right-3 top-28 z-20 w-[min(20rem,calc(100%-1.5rem))]">
      {!liveTracking ? <button type="button" className="ml-auto flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 text-sm font-semibold text-[#1E3A5F] shadow-lg hover:bg-white" onClick={startLiveTracking}><Navigation size={16} />Theo dõi trực tiếp</button> : <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-sm shadow-xl backdrop-blur">
        <div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-[#1E3A5F]">Đang theo dõi vị trí</p><p className="mt-0.5 text-xs text-slate-500">{completedDayStops}/{dayStops.length} điểm của ngày đã hoàn thành</p></div><button type="button" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Dừng theo dõi vị trí" title="Dừng theo dõi" onClick={stopLiveTracking}><Square size={15} /></button></div>
        {liveTarget ? <div className="mt-3 border-t border-slate-100 pt-3"><p className="text-xs text-slate-500">Điểm tiếp theo</p><button type="button" className="mt-0.5 block max-w-full truncate text-left font-semibold text-slate-800 hover:underline" onClick={() => onSelectStop(liveTarget.id)}>{liveTarget.name}</button>{liveDistance !== null && <p className="mt-1 text-xs text-slate-600">Cách khoảng {liveDistance < 1 ? `${Math.round(liveDistance * 1000)} m` : `${liveDistance.toFixed(1)} km`} theo đường thẳng</p>}<button type="button" className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#294e7b]" onClick={() => setCompletedStopIds(previous => previous.includes(liveTarget.id) ? previous : [...previous, liveTarget.id])}><Check size={13} />Đánh dấu đã đến</button></div> : <p className="mt-3 border-t border-slate-100 pt-3 text-xs font-medium text-emerald-700">Đã hoàn thành các điểm dừng của ngày này.</p>}
        {liveLocation && <button type="button" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A5F] hover:underline" onClick={() => mapRef.current?.flyTo({ center: liveLocation.coordinates, zoom: 15, duration: 500 })}><LocateFixed size={13} />Đưa bản đồ về vị trí của tôi</button>}
      </div>}
      {liveLocationError && <div role="alert" className="mt-2 rounded-lg border border-amber-200 bg-white/95 px-3 py-2 text-xs text-amber-800 shadow">{liveLocationError}</div>}
    </div>
    {!mapReady && !mapError && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-100/70 text-sm text-slate-600">Đang tải bản đồ...</div>}
    {mapReady && mapPois.isFetching && <div className="pointer-events-none absolute bottom-14 left-3 z-10 rounded-lg bg-white/95 px-3 py-2 text-xs text-slate-600 shadow">Đang cập nhật địa điểm Mapbox trong khung bản đồ…</div>}
    {mapReady && mapPois.error && <div role="alert" className="absolute bottom-14 left-3 z-10 rounded-lg border border-red-200 bg-white/95 px-3 py-2 text-xs text-red-700 shadow">Không thể tải địa điểm từ Mapbox hoặc danh mục dự phòng.</div>}
    {mapError && <div role="alert" className="absolute left-4 right-16 top-[4.5rem] z-10 max-w-xl rounded-xl border border-red-200 bg-white/95 p-4 text-sm text-red-700 shadow">{mapError}</div>}
    {selectingCustomStop && <div role="status" className="absolute bottom-14 left-3 z-10 max-w-[min(90%,28rem)] rounded-lg bg-white/95 px-3 py-2 text-sm text-slate-700 shadow">Bấm vị trí muốn ghim, rồi nhập tên và địa chỉ điểm dừng.<button type="button" className="ml-2 font-semibold text-[#1E3A5F] hover:underline" onClick={() => { pendingCustomStopNameRef.current = null; setSelectingCustomStop(false) }}>Hủy</button></div>}
    <div className="absolute bottom-3 left-3 z-10 rounded-lg bg-white/95 px-3 py-2 text-xs text-slate-600 shadow">POI: {mapPois.data?.meta.provider === 'BACKEND_FALLBACK' ? 'danh mục dự phòng' : 'Mapbox'} · Chọn marker để xem chi tiết · © Mapbox</div>
  </div>
}
