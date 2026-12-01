import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import mapboxgl, { type Map as MapboxMap, type Marker } from 'mapbox-gl'
import { ArrowRight, MapPin, Maximize2, Minimize2, Star, X } from 'lucide-react'
import 'mapbox-gl/dist/mapbox-gl.css'
import { hasValidCoordinates } from '@/lib/coordinates'
import { mapboxLocaleVi } from '@/lib/mapbox-locale'
import { travelImage } from '@/lib/travel-images'
import { useMapboxToken } from '@/lib/use-mapbox-token'
import { currency } from '@/lib/utils'
import { formatPoiCategory, type ExplorePoiItem } from './types'

interface Props {
  items: ExplorePoiItem[]
  activeId?: string | null
  hoveredId?: string | null
  onlyShowActiveMarker?: boolean
  pinIndexOffset?: number
  expanded?: boolean
  onToggleExpand?: () => void
  onClose?: () => void
  onSelectPoi: (id: string) => void
}

const DEFAULT_CENTER: [number, number] = [108.2022, 16.0544]

function MapHoverCard({
  item,
  index,
  position,
  onMouseEnter,
  onMouseLeave,
  onClose,
}: {
  item: ExplorePoiItem
  index: number
  position: { x: number; y: number }
  onMouseEnter: () => void
  onMouseLeave: () => void
  onClose: () => void
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const fallback = travelImage(item.city, item.type)
  const imageSrc = !imgFailed && item.image ? item.image : fallback
  const detailPath = item.type === 'hotel' ? `/hotels/${item.id}` : `/explore/${item.id}`
  const categoryLabel = formatPoiCategory(item.category, item.type)

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      className="absolute z-30 -translate-x-1/2 -translate-y-full pb-3"
    >
      <div
        role="dialog"
        aria-label={`Thông tin nhanh ${item.name}`}
        className="w-[264px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex gap-2.5 p-2.5">
          <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100">
            {imageSrc ? (
              <img
                src={imageSrc}
                alt={item.name}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-slate-400">
                <MapPin size={18} />
              </div>
            )}
            <span className="absolute left-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1E3A5F] px-1 text-[10px] font-bold text-white">
              {index + 1}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-1">
              <p className="line-clamp-2 text-xs font-bold leading-snug text-slate-900">
                {item.name}
              </p>
              <button
                type="button"
                aria-label="Đóng thẻ xem nhanh"
                onClick={onClose}
                className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={13} />
              </button>
            </div>
            <p className="mt-0.5 truncate text-[11px] font-medium text-[#1E3A5F]">
              {categoryLabel}
            </p>
            {typeof item.rating === 'number' && item.rating > 0 && (
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600">
                <Star size={11} className="text-amber-500" fill="currentColor" />
                <span className="font-semibold text-slate-900">{item.rating.toFixed(1)}</span>
                {typeof item.reviewCount === 'number' && item.reviewCount > 0 && (
                  <span>({item.reviewCount.toLocaleString('vi-VN')})</span>
                )}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-2.5 py-2">
          <span className="truncate text-[11px] text-slate-500">
            {item.price !== null
              ? item.price > 0
                ? currency(item.price)
                : 'Miễn phí'
              : item.city}
          </span>
          <Link
            to={detailPath}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#1E3A5F] hover:underline"
          >
            Xem chi tiết
            <ArrowRight size={12} />
          </Link>
        </div>
      </div>
    </div>
  )
}

export function PoiResultsMap({
  items,
  activeId,
  hoveredId,
  onlyShowActiveMarker = false,
  pinIndexOffset = 0,
  expanded = false,
  onToggleExpand,
  onClose,
  onSelectPoi,
}: Props) {
  const token = useMapboxToken()
  const webglSupported = useMemo(() => {
    try {
      return mapboxgl.supported()
    } catch {
      return false
    }
  }, [])
  const wrapperRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapboxMap | null>(null)
  const markersRef = useRef<Marker[]>([])
  const closeHoverTimerRef = useRef<number | null>(null)
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState('')
  const [markerPreviewId, setMarkerPreviewId] = useState<string | null>(null)
  const [previewPos, setPreviewPos] = useState<{ x: number; y: number } | null>(null)
  const onSelectPoiEvent = useEffectEvent(onSelectPoi)

  const mappable = useMemo(
    () =>
      items
        .map((item, idx) => ({ item, index: pinIndexOffset + idx }))
        .filter(({ item }) => {
          if (!hasValidCoordinates(item.lat ?? undefined, item.lng ?? undefined)) return false
          if (onlyShowActiveMarker) return Boolean(activeId && item.id === activeId)
          return true
        }),
    [activeId, items, onlyShowActiveMarker, pinIndexOffset],
  )
  const mappableRef = useRef(mappable)
  useEffect(() => {
    mappableRef.current = mappable
  }, [mappable])

  const itemSignature = useMemo(
    () => mappable.map(({ item }) => `${item.id}:${item.lat}:${item.lng}`).join('|'),
    [mappable],
  )

  const markerPreviewIdRef = useRef<string | null>(null)
  useEffect(() => {
    markerPreviewIdRef.current = markerPreviewId
  }, [markerPreviewId])

  const cancelHoverClose = () => {
    if (closeHoverTimerRef.current !== null) {
      window.clearTimeout(closeHoverTimerRef.current)
      closeHoverTimerRef.current = null
    }
  }

  const scheduleHoverClose = () => {
    cancelHoverClose()
    closeHoverTimerRef.current = window.setTimeout(() => {
      setMarkerPreviewId(null)
    }, 350)
  }

  const computeCardPosition = (lng: number, lat: number) => {
    const map = mapRef.current
    const box = wrapperRef.current
    if (!map || !box) return null
    const projected = map.project([lng, lat])
    const width = box.clientWidth || 360
    const x = Math.max(142, Math.min(width - 142, projected.x + 16))
    const y = Math.max(150, projected.y - 4)
    return { x, y }
  }

  const syncPreviewPosition = useEffectEvent(() => {
    const id = markerPreviewIdRef.current
    if (!id) return
    const target = mappableRef.current.find(({ item }) => item.id === id)
    if (!target) {
      setMarkerPreviewId(null)
      return
    }
    setPreviewPos(computeCardPosition(target.item.lng!, target.item.lat!))
  })

  const openMarkerPreview = useEffectEvent((id: string, lng: number, lat: number) => {
    cancelHoverClose()
    setMarkerPreviewId(id)
    setPreviewPos(computeCardPosition(lng, lat))
  })

  const scheduleMarkerLeave = useEffectEvent(() => {
    scheduleHoverClose()
  })

  useEffect(() => {
    return () => cancelHoverClose()
  }, [])

  useEffect(() => {
    if (!token || !webglSupported || !containerRef.current) return
    containerRef.current.replaceChildren()
    let map: MapboxMap
    try {
      map = new mapboxgl.Map({
        locale: mapboxLocaleVi,
        accessToken: token,
        container: containerRef.current,
        style: 'mapbox://styles/mapbox/streets-v12',
        center: DEFAULT_CENTER,
        zoom: 11,
        cooperativeGestures: true,
      })
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMapError('Không khởi tạo được bản đồ Mapbox. Kiểm tra cấu hình token.')
      return
    }
    mapRef.current = map
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(containerRef.current)

    let loaded = false
    const timeout = window.setTimeout(() => {
      if (!loaded) setMapError('Bản đồ tải chậm. Kiểm tra kết nối mạng hoặc token Mapbox.')
    }, 12000)

    map.on('load', () => {
      loaded = true
      window.clearTimeout(timeout)
      setMapError('')
      setMapReady(true)
      map.resize()
    })
    map.on('dragstart', () => {
      setMarkerPreviewId(null)
    })
    map.on('move', () => {
      syncPreviewPosition()
    })
    map.on('error', () => {
      if (!loaded) {
        window.clearTimeout(timeout)
        setMapError('Không tải được bản đồ Mapbox.')
      }
    })

    return () => {
      window.clearTimeout(timeout)
      observer.disconnect()
      markersRef.current.forEach(marker => marker.remove())
      markersRef.current = []
      map.remove()
      mapRef.current = null
      setMapReady(false)
    }
  }, [token, webglSupported])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return

    markersRef.current.forEach(marker => marker.remove())
    markersRef.current = []

    mappable.forEach(({ item, index }) => {
      const isHighlighted = activeId === item.id || hoveredId === item.id
      const wrapper = document.createElement('button')
      wrapper.type = 'button'
      wrapper.setAttribute('aria-label', `${index + 1}. ${item.name}`)
      wrapper.title = item.name
      wrapper.className = 'group relative flex items-center gap-1.5 border-0 bg-transparent p-0 focus:outline-none'
      wrapper.style.zIndex = isHighlighted ? '20' : '1'

      const pin = document.createElement('span')
      pin.textContent = String(index + 1)
      pin.className = isHighlighted
        ? 'flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#1E3A5F] bg-white text-sm font-bold text-[#1E3A5F] shadow-lg transition-transform scale-110'
        : 'flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#1E3A5F] text-xs font-bold text-white shadow-md transition-transform hover:scale-110'
      wrapper.append(pin)

      if (isHighlighted || mappable.length <= 6) {
        const label = document.createElement('span')
        label.textContent = item.name
        label.className =
          'max-w-[140px] truncate rounded-md bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200'
        wrapper.append(label)
      }

      wrapper.addEventListener('mouseenter', () => {
        openMarkerPreview(item.id, item.lng!, item.lat!)
      })
      wrapper.addEventListener('mouseleave', () => {
        scheduleMarkerLeave()
      })
      wrapper.addEventListener('click', event => {
        event.stopPropagation()
        openMarkerPreview(item.id, item.lng!, item.lat!)
        onSelectPoiEvent(item.id)
      })

      const marker = new mapboxgl.Marker({ element: wrapper, anchor: 'left' })
        .setLngLat([item.lng!, item.lat!])
        .addTo(map)
      markersRef.current.push(marker)
    })
  }, [activeId, hoveredId, mapReady, mappable])

  useEffect(() => {
    const map = mapRef.current
    const current = mappableRef.current
    if (!map || !mapReady || !current.length) return
    if (current.length === 1) {
      map.flyTo({ center: [current[0]!.item.lng!, current[0]!.item.lat!], zoom: 14, duration: 600 })
      return
    }
    const bounds = new mapboxgl.LngLatBounds()
    current.forEach(({ item }) => bounds.extend([item.lng!, item.lat!]))
    map.fitBounds(bounds, { padding: 56, maxZoom: 14, duration: 600 })
  }, [itemSignature, mapReady])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !activeId) return
    const target = mappable.find(({ item }) => item.id === activeId)
    if (target) {
      map.flyTo({ center: [target.item.lng!, target.item.lat!], zoom: Math.max(map.getZoom(), 13.5), duration: 500 })
    }
  }, [activeId, mapReady, mappable])

  const previewEntry = markerPreviewId
    ? mappable.find(({ item }) => item.id === markerPreviewId) ?? null
    : null

  if (!token) {
    return (
      <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
        <MapPin size={28} className="text-slate-400" />
        <p className="mt-3 text-sm font-semibold text-slate-800">Chưa cấu hình Mapbox</p>
        <p className="mt-1 max-w-xs text-xs text-slate-500">
          Thêm <code className="rounded bg-white px-1 py-0.5">VITE_MAPBOX_ACCESS_TOKEN</code> để xem vị trí các địa điểm trên bản đồ.
        </p>
      </div>
    )
  }

  return (
    <section
      ref={wrapperRef}
      aria-label="Bản đồ vị trí địa điểm"
      className="relative h-full min-h-[460px] min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm lg:min-h-0"
    >
      <div ref={containerRef} className="h-full w-full" />

      <div className="absolute left-3 top-3 z-20 flex items-center gap-2">
        {onToggleExpand && (
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={expanded ? 'Thu gọn bản đồ' : 'Phóng to bản đồ'}
            title={expanded ? 'Thu gọn bản đồ' : 'Phóng to bản đồ'}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-md transition hover:bg-white hover:text-[#1E3A5F]"
          >
            {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        )}

        <div className="max-w-[220px] truncate rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-md ring-1 ring-slate-200/80">
          {onlyShowActiveMarker
            ? mappable.length > 0
              ? `Đang ghim: ${mappable[0]!.item.name}`
              : 'Bấm "Trên bản đồ" để ghim địa điểm'
            : mappable.length > 0
              ? `${mappable.length}/${items.length} điểm trên bản đồ`
              : 'Chưa có tọa độ bản đồ'}
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bản đồ"
            title="Đóng bản đồ"
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-md transition hover:bg-white hover:text-slate-900 lg:flex"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {previewEntry && previewPos && (
        <MapHoverCard
          key={previewEntry.item.id}
          item={previewEntry.item}
          index={previewEntry.index}
          position={previewPos}
          onMouseEnter={cancelHoverClose}
          onMouseLeave={scheduleHoverClose}
          onClose={() => setMarkerPreviewId(null)}
        />
      )}

      {!webglSupported && (
        <div
          role="alert"
          className="absolute inset-x-3 top-14 z-20 rounded-xl border border-amber-200 bg-white/95 p-3 text-xs text-amber-800 shadow"
        >
          Trình duyệt không hỗ trợ WebGL để hiển thị bản đồ tương tác.
        </div>
      )}

      {!mapReady && webglSupported && !mapError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-100/80 text-xs text-slate-600">
          Đang tải bản đồ...
        </div>
      )}

      {mapError && (
        <div
          role="alert"
          className="absolute inset-x-3 top-14 z-20 rounded-xl border border-amber-200 bg-white/95 p-3 text-xs text-amber-800 shadow"
        >
          {mapError}
        </div>
      )}
    </section>
  )
}
