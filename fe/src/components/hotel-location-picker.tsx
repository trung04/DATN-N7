import { useMapboxToken } from '@/lib/use-mapbox-token'
import { mapboxLocaleVi } from '@/lib/mapbox-locale'
import { useCallback, useEffect, useRef, useState } from 'react'
import mapboxgl, { type Map as MapboxMap, type Marker } from 'mapbox-gl'
import { LoaderCircle, LocateFixed, MapPin, Search, X } from 'lucide-react'
import { Button } from './ui/button'
import { DEFAULT_VIETNAM_CENTER, isMapboxSupported } from '@/components/shared/map/use-mapbox-support'
import { hasValidCoordinates, type HotelCoordinates } from '@/lib/coordinates'
import { searchHotelLocations } from '@/lib/hotel-location-search'
import {
  MapboxGeocodingError,
  reverseGeocodeMapboxAddress,
  searchMapboxAddresses,
} from '@/lib/mapbox-geocoding'
import 'mapbox-gl/dist/mapbox-gl.css'

interface LocationSuggestion {
  id: string
  name: string
  address: string
  latitude: number
  longitude: number
}

interface Props {
  latitude?: number | null
  longitude?: number | null
  address: string
  disabled?: boolean
  required?: boolean
  onChange: (point: HotelCoordinates) => void
  onAddressChange?: (address: string) => void
}

const DEFAULT_FALLBACK_ZOOM = 5

export function HotelLocationPicker({
  latitude,
  longitude,
  address,
  disabled = false,
  required = false,
  onChange,
  onAddressChange,
}: Props) {
  const token = useMapboxToken()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapboxMap | null>(null)
  const markerRef = useRef<Marker | null>(null)
  const onChangeRef = useRef(onChange)
  const onAddressChangeRef = useRef(onAddressChange)
  const addressRef = useRef(address)
  const initialPoint = useRef({ latitude, longitude })
  const requestRef = useRef(0)
  const searchRef = useRef<AbortController | null>(null)
  const reverseRef = useRef<AbortController | null>(null)

  const [mapInstance, setMapInstance] = useState<MapboxMap | null>(null)
  const [mapError, setMapError] = useState('')
  const [locationError, setLocationError] = useState('')
  const [locating, setLocating] = useState(false)
  const [searching, setSearching] = useState(false)
  const [autocompleteArmed, setAutocompleteArmed] = useState(false)
  const [suggestions, setSuggestions] = useState<LocationSuggestion[] | null>(null)
  const [pinAddressSuggestion, setPinAddressSuggestion] = useState<string | null>(null)
  const [resolvingAddress, setResolvingAddress] = useState(false)
  const [internalAddress, setInternalAddress] = useState(address)

  const controlled = onAddressChange !== undefined
  const currentAddress = controlled ? address : internalAddress
  const valid = hasValidCoordinates(latitude, longitude)
  const empty = latitude == null && longitude == null

  useEffect(() => { onChangeRef.current = onChange }, [onChange])
  useEffect(() => { onAddressChangeRef.current = onAddressChange }, [onAddressChange])
  useEffect(() => { addressRef.current = currentAddress }, [currentAddress])
  useEffect(() => { initialPoint.current = { latitude, longitude } }, [latitude, longitude])
  useEffect(() => () => {
    requestRef.current += 1
    searchRef.current?.abort()
    reverseRef.current?.abort()
  }, [])

  const updateAddress = useCallback((nextAddress: string) => {
    if (onAddressChangeRef.current) onAddressChangeRef.current(nextAddress)
    else setInternalAddress(nextAddress)
  }, [])

  const reverseLookup = useCallback(async (point: HotelCoordinates) => {
    if (!token || !hasValidCoordinates(point.latitude, point.longitude)) return
    reverseRef.current?.abort()
    const controller = new AbortController()
    reverseRef.current = controller
    const request = ++requestRef.current
    setResolvingAddress(true)
    try {
      const reversed = await reverseGeocodeMapboxAddress(
        [point.longitude!, point.latitude!],
        token,
        controller.signal,
      )
      if (controller.signal.aborted || request !== requestRef.current || !reversed?.address) return
      if (!addressRef.current.trim()) {
        setAutocompleteArmed(false)
        setPinAddressSuggestion(null)
        updateAddress(reversed.address)
      } else if (reversed.address.trim() !== addressRef.current.trim()) {
        setPinAddressSuggestion(reversed.address)
      } else {
        setPinAddressSuggestion(null)
      }
    } catch {
      // Keep manual address editing available if reverse geocoding fails.
    } finally {
      if (request === requestRef.current) setResolvingAddress(false)
    }
  }, [token, updateAddress])

  const choose = useCallback((point: HotelCoordinates, options?: { reverseGeocode?: boolean }) => {
    requestRef.current += 1
    searchRef.current?.abort()
    reverseRef.current?.abort()
    setSearching(false)
    setAutocompleteArmed(false)
    setSuggestions(null)
    setPinAddressSuggestion(null)
    setResolvingAddress(false)
    setLocating(false)
    setLocationError('')
    onChangeRef.current(point)
    if (options?.reverseGeocode && hasValidCoordinates(point.latitude, point.longitude)) {
      void reverseLookup(point)
    }
  }, [reverseLookup])

  const runSearch = useCallback(async (rawQuery: string, { silentEmpty = false } = {}) => {
    if (disabled) return
    const query = rawQuery.trim().replace(/\s+/g, ' ')
    if (query.length < 3 || query.length > 200) {
      if (!silentEmpty) setLocationError('Nhập địa chỉ từ 3 đến 200 ký tự để tìm vị trí.')
      return
    }
    searchRef.current?.abort()
    const controller = new AbortController()
    searchRef.current = controller
    const request = ++requestRef.current
    setLocating(false)
    setSearching(true)
    setLocationError('')
    setSuggestions(null)
    try {
      let items: LocationSuggestion[]
      if (token) {
        const center = mapRef.current?.getCenter()
        const proximity: [number, number] = center ? [center.lng, center.lat] : DEFAULT_VIETNAM_CENTER
        const results = await searchMapboxAddresses(query, token, proximity, controller.signal)
        items = results.map(item => ({
          id: item.id,
          name: item.name,
          address: item.address,
          latitude: item.coordinates[1],
          longitude: item.coordinates[0],
        }))
      } else {
        const results = await searchHotelLocations(query, controller.signal)
        items = results.map(item => ({
          id: item.id,
          name: item.address,
          address: item.address,
          latitude: item.latitude,
          longitude: item.longitude,
        }))
      }
      if (controller.signal.aborted || request !== requestRef.current) return
      if (!items.length) {
        setSuggestions(null)
        setLocationError('Không tìm thấy địa chỉ phù hợp. Hãy thêm tên đường, phường hoặc thành phố rồi tìm lại.')
        return
      }
      setSuggestions(items)
    } catch (error) {
      if (!controller.signal.aborted && request === requestRef.current) {
        const status = error instanceof MapboxGeocodingError
          ? error.status
          : (error as { status?: number })?.status
        setLocationError(
          status === 429
            ? 'Dịch vụ tìm địa chỉ đang bận. Vui lòng chờ một lát rồi tìm lại.'
            : 'Chưa tìm được địa chỉ trên bản đồ. Hãy thử lại hoặc chọn vị trí thủ công.',
        )
      }
    } finally {
      if (request === requestRef.current) setSearching(false)
    }
  }, [disabled, token])

  // Debounced Mapbox autocomplete matching ItineraryMap (only after user edits the field).
  useEffect(() => {
    const query = currentAddress.trim()
    if (!token || disabled || !autocompleteArmed || query.length < 3) return
    const timer = window.setTimeout(() => {
      void runSearch(query, { silentEmpty: true })
    }, 450)
    return () => {
      window.clearTimeout(timer)
    }
  }, [autocompleteArmed, currentAddress, disabled, runSearch, token])

  useEffect(() => {
    if (!token || !containerRef.current) return
    let map: MapboxMap | undefined
    let observer: ResizeObserver | undefined
    let timer: number | undefined
    // Start after layout so Mapbox sees the container's final dimensions.
    const frame = window.requestAnimationFrame(() => {
      if (!containerRef.current) return
      if (!isMapboxSupported()) {
        setMapError('Trình duyệt chưa hỗ trợ bản đồ tương tác. Bạn vẫn có thể nhập tọa độ hoặc lấy vị trí hiện tại.')
        return
      }
      const initial = initialPoint.current
      const hasInitial = hasValidCoordinates(initial.latitude, initial.longitude)
      try {
        map = new mapboxgl.Map({
          locale: mapboxLocaleVi,
          container: containerRef.current,
          accessToken: token,
          style: 'mapbox://styles/mapbox/streets-v12',
          center: hasInitial ? [initial.longitude!, initial.latitude!] : DEFAULT_VIETNAM_CENTER,
          zoom: hasInitial ? 15 : DEFAULT_FALLBACK_ZOOM,
          cooperativeGestures: true,
        })
      } catch {
        setMapError('Chưa mở được bản đồ. Bạn vẫn có thể nhập tọa độ hoặc lấy vị trí hiện tại.')
        return
      }
      mapRef.current = map
      setMapInstance(map)
      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
      let loaded = false
      map.once('load', () => { loaded = true; setMapError('') })
      map.on('error', () => {
        if (!loaded) setMapError('Chưa tải được bản đồ. Hãy kiểm tra kết nối hoặc nhập tọa độ bên dưới.')
      })
      if (!disabled) {
        map.on('click', event => {
          const point = event.lngLat.wrap()
          choose(
            { latitude: Number(point.lat.toFixed(7)), longitude: Number(point.lng.toFixed(7)) },
            { reverseGeocode: true },
          )
        })
      }
      observer = new ResizeObserver(() => map?.resize())
      observer.observe(containerRef.current)
      timer = window.setTimeout(() => {
        if (!loaded) setMapError('Bản đồ tải quá lâu. Bạn vẫn có thể nhập tọa độ bên dưới.')
      }, 12000)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      if (timer !== undefined) window.clearTimeout(timer)
      observer?.disconnect()
      markerRef.current?.remove()
      markerRef.current = null
      map?.remove()
      mapRef.current = null
    }
  }, [choose, disabled, token])

  useEffect(() => {
    const map = mapInstance
    if (!map || mapRef.current !== map) return
    if (!valid) { markerRef.current?.remove(); markerRef.current = null; return }
    if (!markerRef.current) {
      const marker = new mapboxgl.Marker({ color: '#1E3A5F', draggable: !disabled })
        .setLngLat([longitude!, latitude!])
        .addTo(map)
      marker.on('dragend', () => {
        const point = marker.getLngLat().wrap()
        choose(
          { latitude: Number(point.lat.toFixed(7)), longitude: Number(point.lng.toFixed(7)) },
          { reverseGeocode: true },
        )
      })
      markerRef.current = marker
    }
    markerRef.current.setLngLat([longitude!, latitude!])
    map.easeTo({ center: [longitude!, latitude!], zoom: Math.max(map.getZoom(), 15), duration: 350 })
  }, [mapInstance, latitude, longitude, valid, disabled, choose])

  const locate = () => {
    searchRef.current?.abort()
    reverseRef.current?.abort()
    setSearching(false)
    setAutocompleteArmed(false)
    setSuggestions(null)
    setLocationError('')
    if (!window.isSecureContext || !navigator.geolocation) {
      setLocationError('Cần mở website bằng HTTPS và dùng trình duyệt hỗ trợ định vị. Bạn có thể chọn trên bản đồ hoặc nhập tọa độ.')
      return
    }
    const request = ++requestRef.current
    setLocating(true)
    navigator.geolocation.getCurrentPosition(position => {
      if (request !== requestRef.current) return
      choose(
        { latitude: position.coords.latitude, longitude: position.coords.longitude },
        { reverseGeocode: true },
      )
    }, error => {
      if (request !== requestRef.current) return
      setLocating(false)
      setLocationError(
        error.code === 1
          ? 'Bạn chưa cho phép truy cập vị trí. Hãy cấp quyền hoặc chọn vị trí thủ công.'
          : 'Chưa lấy được vị trí hiện tại. Hãy thử lại hoặc chọn vị trí thủ công.',
      )
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 })
  }

  const handleSelectSuggestion = (result: LocationSuggestion) => {
    updateAddress(result.address)
    choose({ latitude: result.latitude, longitude: result.longitude })
  }

  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4" aria-labelledby="hotel-location-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="hotel-location-title" className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <MapPin size={17} className="text-brand-navy" />
            Địa chỉ và vị trí khách sạn
          </h3>
          <p className="mt-1 text-xs leading-5 text-slate-600">
            Nhập địa chỉ để tìm gợi ý từ bản đồ, hoặc bấm trực tiếp / kéo ghim đúng lối vào khách sạn.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={disabled || locating} onClick={locate}>
            {locating ? <LoaderCircle size={16} className="animate-spin" /> : <LocateFixed size={16} />}
            Dùng vị trí hiện tại
          </Button>
          {!empty && (
            <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => choose({ latitude: null, longitude: null })}>
              <X size={16} />
              Xóa vị trí
            </Button>
          )}
        </div>
      </div>

      <div className="relative mt-3 flex flex-col items-stretch gap-2 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-sm font-medium text-slate-700">
          Địa chỉ
          <input
            type="text"
            role="combobox"
            aria-expanded={Boolean(suggestions?.length)}
            aria-autocomplete="list"
            autoComplete="off"
            required={required}
            pattern={required ? '.*\\S.*' : undefined}
            maxLength={500}
            disabled={disabled}
            value={currentAddress}
            placeholder="Nhập số nhà, tên đường, phường/xã, quận/huyện, tỉnh/thành phố"
            onChange={event => {
              requestRef.current += 1
              searchRef.current?.abort()
              reverseRef.current?.abort()
              setLocating(false)
              setSearching(false)
              setResolvingAddress(false)
              setLocationError('')
              setPinAddressSuggestion(null)
              setSuggestions(null)
              setAutocompleteArmed(Boolean(token))
              updateAddress(event.target.value)
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                setAutocompleteArmed(false)
                if (!searching) void runSearch(currentAddress)
              } else if (event.key === 'Escape') {
                setSuggestions(null)
              }
            }}
          />
        </label>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-[38px] shrink-0"
          disabled={disabled || searching}
          onClick={() => {
            setAutocompleteArmed(false)
            void runSearch(currentAddress)
          }}
        >
          {searching ? <LoaderCircle size={16} className="animate-spin" /> : <Search size={16} />}
          Tìm trên bản đồ
        </Button>

        {suggestions && (
          <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
              <span>Chọn địa chỉ phù hợp với khách sạn</span>
              <button
                type="button"
                aria-label="Đóng gợi ý địa chỉ"
                className="rounded p-0.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-700"
                onClick={() => setSuggestions(null)}
              >
                <X size={14} />
              </button>
            </div>
            <ul role="listbox" aria-label="Gợi ý địa chỉ" className="max-h-60 divide-y divide-slate-100 overflow-y-auto">
              {suggestions.map(result => (
                <li key={result.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected="false"
                    disabled={disabled}
                    aria-label={`Chọn vị trí: ${result.address}`}
                    className="block w-full px-3 py-2.5 text-left text-sm hover:bg-slate-50 disabled:opacity-60"
                    onClick={() => handleSelectSuggestion(result)}
                  >
                    <span className="block font-medium text-slate-800">{result.name}</span>
                    {result.address !== result.name && (
                      <span className="mt-0.5 block text-xs text-slate-500">{result.address}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {searching && <p role="status" className="mt-2 text-xs text-slate-600">Đang tìm gợi ý địa chỉ…</p>}
      {resolvingAddress && <p role="status" className="mt-2 text-xs text-slate-600">Đang tra địa chỉ tại vị trí ghim…</p>}
      {pinAddressSuggestion && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-brand-navy-soft/70 px-3 py-2 text-xs text-slate-700">
          <span className="min-w-0 break-words">
            <strong>Địa chỉ tại ghim:</strong> {pinAddressSuggestion}
          </span>
          <div className="flex shrink-0 gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={disabled}
              onClick={() => {
                updateAddress(pinAddressSuggestion)
                setPinAddressSuggestion(null)
              }}
            >
              Dùng địa chỉ này
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setPinAddressSuggestion(null)}
            >
              Bỏ qua
            </Button>
          </div>
        </div>
      )}

      {token ? (
        <div
          ref={containerRef}
          className="mt-3 h-60 w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100 sm:h-72"
          aria-label="Bản đồ chọn vị trí khách sạn"
        />
      ) : (
        <p className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600">
          Bản đồ chưa được cấu hình. Bạn vẫn có thể tìm địa chỉ, nhập tọa độ hoặc dùng vị trí hiện tại.
        </p>
      )}

      {mapError && <p role="status" className="mt-2 text-sm text-amber-800">{mapError}</p>}
      {!token && (
        <p className="mt-2 text-xs text-slate-500">
          Dữ liệu địa chỉ ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">
            Cộng tác viên OpenStreetMap
          </a>
        </p>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">
          Vĩ độ
          <input
            aria-label="Vĩ độ khách sạn"
            type="number"
            min={-90}
            max={90}
            step="any"
            placeholder="Ví dụ: 16.0614"
            disabled={disabled}
            value={latitude ?? ''}
            onChange={event => choose({
              latitude: event.target.value === '' ? null : Number(event.target.value),
              longitude: longitude ?? null,
            })}
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Kinh độ
          <input
            aria-label="Kinh độ khách sạn"
            type="number"
            min={-180}
            max={180}
            step="any"
            placeholder="Ví dụ: 108.2468"
            disabled={disabled}
            value={longitude ?? ''}
            onChange={event => choose({
              latitude: latitude ?? null,
              longitude: event.target.value === '' ? null : Number(event.target.value),
            })}
          />
        </label>
      </div>
      {!empty && !valid && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          Nhập đủ vĩ độ từ −90 đến 90 và kinh độ từ −180 đến 180, hoặc xóa cả hai.
        </p>
      )}
      {locationError && <p role="alert" className="mt-2 text-sm text-red-700">{locationError}</p>}
      <p className="mt-2.5 text-xs leading-5 text-slate-500">
        {empty
          ? 'Chưa đặt vị trí. Khách sạn vẫn tìm được theo tên/thành phố, nhưng sẽ không xuất hiện trong “Gần tôi”.'
          : 'Lưu hồ sơ khách sạn để lưu thay đổi vị trí.'}{' '}
        Khi đổi địa chỉ, hãy kiểm tra lại ghim trên bản đồ.
      </p>
    </section>
  )
}
