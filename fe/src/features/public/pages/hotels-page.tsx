import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, MapPin, Menu, RotateCcw, Search, SlidersHorizontal, Sparkles, Star, X } from 'lucide-react'
import { useNavDrawerStore } from '@/stores/nav-drawer'
import { EmptyState, ErrorState, Feedback, LoadingState } from '@/components/common'
import { HotelDestinationSearch } from '@/components/hotel-destination-search'
import { HotelSearchForm } from '@/components/hotel-search-form'
import { Button } from '@/components/ui/button'
import { usePublicHotelsCatalog, usePublicPlace, usePublicPlaceOptions, usePublicRoomsCatalog } from '@/hooks/data'
import { getTopCities } from '@/lib/featured-cities'
import { buildPriceFilterOptions } from '@/lib/price-filters'
import {
  hotelSearchParams,
  matchesHotelSelection,
  NEARBY_HOTEL_RADIUS_KM,
  readHotelSearchSelection,
  type HotelSearchSelection,
} from '@/lib/hotel-search'
import { findMatchingRoomGroups, readChildAges, readRequestedRoomCount } from '@/lib/room-occupancy'
import { travelImage } from '@/lib/travel-images'
import { useSearchDraft } from '@/lib/use-search-filters'
import { day, currency, errorMessage, nights, todayPlus } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { HotelCard } from '../components/hotel-card'
import { HOTELS_PER_PAGE, hotelPageTokens, MAX_SEARCH_CHILDREN } from '../components/hotel-display'

export function HotelsPage() {
  const [params, setParams] = useSearchParams()
  const hotelsQuery = usePublicHotelsCatalog()
  const roomsQuery = usePublicRoomsCatalog()
  const placeOptionsQuery = usePublicPlaceOptions()
  const placeId = params.get('placeId') ?? ''
  const selectedPlaceQuery = usePublicPlace(placeId || undefined)
  const hotels = useMemo(() => hotelsQuery.data ?? [], [hotelsQuery.data])
  const allRooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data])
  const topCities = useMemo(() => getTopCities(placeOptionsQuery.data, 3), [placeOptionsQuery.data])
  const priceOptions = useMemo(
    () => buildPriceFilterOptions(allRooms.map(room => room.basePrice)),
    [allRooms],
  )
  const selectedDestinations = useMemo(
    () => (selectedPlaceQuery.data ? [selectedPlaceQuery.data] : []),
    [selectedPlaceQuery.data],
  )
  const isLoading = hotelsQuery.isPending || roomsQuery.isPending || (Boolean(placeId) && selectedPlaceQuery.isPending)
  const error = hotelsQuery.error ?? roomsQuery.error ?? (placeId ? selectedPlaceQuery.error : null)
  const appliedDestination = useMemo(
    () => readHotelSearchSelection(params, hotels, selectedDestinations),
    [params, hotels, selectedDestinations],
  )
  const filterParams = new URLSearchParams(params)
  filterParams.delete('page')
  const search = useSearchDraft(
    {
      fields: Object.fromEntries(filterParams),
      keyword: appliedDestination?.label ?? '',
      destination: appliedDestination,
    },
    filterParams.toString(),
  )
  const { keyword } = search.values
  const searchLabel = appliedDestination?.label ?? 'Mọi điểm đến'
  const setKeyword = (value: string) => search.change({ keyword: value, destination: null })
  const city = params.get('city') ?? ''
  const checkIn = params.get('checkIn') ?? todayPlus(7)
  const checkOut = params.get('checkOut') ?? todayPlus(9)
  const adults = Math.max(1, Math.min(12, Math.trunc(Number(params.get('adults'))) || 2))
  const children = Math.max(0, Math.min(MAX_SEARCH_CHILDREN, Number(params.get('children')) || 0))
  const rooms = readRequestedRoomCount(params.get('rooms'))
  const stars = Number(params.get('stars') ?? 0)
  const minRating = Number(params.get('minRating') ?? 0)
  const maxPrice = Number(params.get('maxPrice') ?? 0)
  const sort = params.get('sort') ?? 'recommended'
  const agesParam = params.get('childAges')
  const amenitiesParam = params.get('amenities')
  const childAges = useMemo(() => readChildAges(agesParam, children), [agesParam, children])
  const selectedAmenities = useMemo(() => (amenitiesParam ?? '').split('|').filter(Boolean), [amenitiesParam])
  const validDates = checkIn >= todayPlus(0) && nights(checkIn, checkOut) > 0
  const hotelIds = useMemo(() => hotels.map(hotel => hotel.id), [hotels])

  const availabilityQuery = useQuery({
    queryKey: queryKeys.roomAvailability('all-hotels', checkIn, checkOut),
    queryFn: () => api.searchRoomAvailability({ checkInDate: checkIn, checkOutDate: checkOut }),
    enabled: validDates,
  })
  const guestPoliciesQuery = useQuery({
    queryKey: queryKeys.roomGuestPolicies('hotel-search', hotelIds),
    queryFn: () => api.roomGuestPolicies(hotelIds),
    enabled: hotelIds.length > 0,
    staleTime: 5 * 60 * 1000,
  })

  const applySearch = (values: Record<string, string>) => {
    const next = new URLSearchParams(params)
    Object.entries(values).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)))
    next.delete('page')
    search.reset()
    if (next.toString() !== params.toString()) setParams(next)
  }
  const updateMany = (values: Record<string, string>) =>
    search.change({ fields: { ...search.values.fields, ...values } })
  const selectDestination = (selection: HotelSearchSelection) => {
    search.change({ keyword: selection.label, destination: selection })
  }

  const items = useMemo(() => {
    if (!hotelsQuery.data || !roomsQuery.data) return []
    const matchingGroups = findMatchingRoomGroups(
      allRooms,
      { roomIds: availabilityQuery.data?.availableRoomIds ?? [] },
      { requestedRooms: rooms, adults, childAges },
      guestPoliciesQuery.data,
    )
    const pricesByHotel = new Map<string, number>()
    for (const { room } of matchingGroups) {
      const currentPrice = pricesByHotel.get(room.hotelId)
      if (currentPrice === undefined || room.basePrice < currentPrice) {
        pricesByHotel.set(room.hotelId, room.basePrice)
      }
    }

    return hotels
      .map(hotel => {
        const price = pricesByHotel.get(hotel.id) ?? null
        const matchesAmenities = selectedAmenities.every(amenity => hotel.amenities.includes(amenity))
        return {
          hotel,
          price,
          matchesAmenities,
          matchesSearch: matchesHotelSelection(hotel, appliedDestination, selectedDestinations),
        }
      })
      .filter(
        item =>
          item.price !== null
          && item.matchesSearch
          && item.hotel.stars >= stars
          && (item.hotel.rating ?? 0) >= minRating
          && item.matchesAmenities
          && (!maxPrice || item.price <= maxPrice),
      )
      .sort((a, b) =>
        sort === 'price-asc'
          ? a.price! - b.price!
          : sort === 'price-desc'
            ? b.price! - a.price!
            : sort === 'rating'
              ? (b.hotel.rating ?? 0) - (a.hotel.rating ?? 0)
              : sort === 'stars'
                ? b.hotel.stars - a.hotel.stars
                : (b.hotel.rating ?? 0) - (a.hotel.rating ?? 0) || b.hotel.stars - a.hotel.stars,
      )
  }, [
    hotelsQuery.data,
    roomsQuery.data,
    hotels,
    allRooms,
    selectedDestinations,
    appliedDestination,
    adults,
    rooms,
    childAges,
    stars,
    minRating,
    maxPrice,
    sort,
    selectedAmenities,
    availabilityQuery.data,
    guestPoliciesQuery.data,
  ])

  const totalPages = Math.max(1, Math.ceil(items.length / HOTELS_PER_PAGE))
  const requestedPage = Math.floor(Number(params.get('page')) || 1)
  const currentPage = Math.max(1, Math.min(totalPages, requestedPage))
  const visibleItems = items.slice((currentPage - 1) * HOTELS_PER_PAGE, currentPage * HOTELS_PER_PAGE)
  const firstVisibleItem = items.length ? (currentPage - 1) * HOTELS_PER_PAGE + 1 : 0
  const lastVisibleItem = Math.min(currentPage * HOTELS_PER_PAGE, items.length)
  const pageTokens = hotelPageTokens(currentPage, totalPages)

  const goToPage = (page: number) => {
    if (page < 1 || page > totalPages || page === currentPage) return
    const next = new URLSearchParams(params)
    if (page === 1) next.delete('page')
    else next.set('page', String(page))
    setParams(next)
    document.getElementById('hotel-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const availableAmenities = useMemo(
    () => [...new Set(hotels.flatMap(hotel => hotel.amenities))].sort((a, b) => a.localeCompare(b, 'vi')),
    [hotels],
  )
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const searchBarRef = useRef<HTMLDivElement>(null)
  const [searchBarHeight, setSearchBarHeight] = useState(118)
  useEffect(() => {
    const el = searchBarRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = () => setSearchBarHeight(Math.round(el.getBoundingClientRect().height))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const validRoomPrices = useMemo(
    () => allRooms.map(room => room.basePrice).filter(price => Number.isFinite(price) && price > 0),
    [allRooms],
  )
  const sliderMin = validRoomPrices.length ? Math.min(...validRoomPrices) : 0
  const sliderMax = validRoomPrices.length ? Math.max(...validRoomPrices) : 4_000_000
  const sliderStep = sliderMax - sliderMin > 2_000_000 ? 100_000 : 50_000
  const quickPricePresets = useMemo(() => {
    const candidates = priceOptions.filter(price => price > sliderMin && price < sliderMax)
    if (candidates.length <= 3) return candidates
    const indexes = [0, Math.floor((candidates.length - 1) / 2), candidates.length - 1]
    return [...new Set(indexes.map(index => candidates[index]).filter((price): price is number => Boolean(price)))]
  }, [priceOptions, sliderMin, sliderMax])
  const applyInstantFilter = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)))
    next.delete('page')
    setParams(next)
  }
  const clearAllFilters = () => {
    applyInstantFilter({ stars: '', minRating: '', maxPrice: '', amenities: '' })
  }
  const toggleAmenityFilter = (amenity: string) => {
    const nextAmenities = selectedAmenities.includes(amenity)
      ? selectedAmenities.filter(item => item !== amenity)
      : [...selectedAmenities, amenity]
    applyInstantFilter({ amenities: nextAmenities.join('|') })
  }
  const openNavDrawer = useNavDrawerStore(state => state.setOpen)
  const activeFilterCount = Number(stars > 0) + Number(minRating > 0) + Number(maxPrice > 0) + selectedAmenities.length
  const isSearching = isLoading || availabilityQuery.isPending || guestPoliciesQuery.isPending

  return (
    <div className="container-travel section-pad !pt-4">
      <section className="relative min-h-[190px] overflow-hidden rounded-[28px] bg-brand-navy text-white shadow-[0_12px_32px_-12px_rgba(15,23,42,0.14)] sm:min-h-[215px]">
        <img src={travelImage(city || topCities[0] || 'Đà Nẵng')} alt="Cảnh quan điểm đến" className="absolute inset-0 h-full w-full object-cover opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0F2942]/92 via-brand-navy/72 to-brand-teal/15" />
        <div className="relative max-w-2xl px-6 py-7 sm:px-10 sm:py-9">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-brand-teal-soft">
            <Sparkles size={14} /> HÀNH TRÌNH VIỆT · LƯU TRÚ
          </span>
          <h1 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Tìm nơi nghỉ phù hợp cho chuyến đi
          </h1>
          <p className="mt-2 max-w-lg text-sm leading-6 text-white/85 sm:text-base">
            So sánh phòng còn trống theo ngày, số khách và độ tuổi của trẻ em.
          </p>
        </div>
      </section>

      <div ref={searchBarRef} className="sticky top-0 z-30 -mt-7 mb-5">
        <div className="mx-1 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-[0_14px_34px_-16px_rgba(15,23,42,0.18)] backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Mở menu điều hướng"
              title="Menu điều hướng"
              onClick={() => openNavDrawer(true)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-brand-navy transition hover:border-brand-navy hover:bg-brand-navy-soft"
            >
              <Menu size={18} />
            </button>
            <button
              type="button"
              aria-expanded={mobileSearchOpen}
              onClick={() => setMobileSearchOpen(open => !open)}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-brand-surface px-3 py-2 text-left transition hover:bg-brand-navy-soft/60"
            >
              <Search size={15} className="shrink-0 text-brand-navy" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-brand-navy">{searchLabel}</span>
                <span className="block truncate text-[11px] text-slate-500 tabular-nums">
                  {day(checkIn)} – {day(checkOut)} · {adults} khách, {rooms} phòng
                </span>
              </span>
            </button>
            <button
              type="button"
              aria-expanded={mobileSearchOpen}
              aria-label={mobileSearchOpen ? 'Đóng điều kiện tìm kiếm' : 'Chỉnh sửa điều kiện tìm kiếm'}
              onClick={() => setMobileSearchOpen(open => !open)}
              className={
                'inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border px-3 text-xs font-semibold transition ' +
                (mobileSearchOpen
                  ? 'border-brand-navy bg-brand-navy text-white'
                  : 'border-slate-200 bg-white text-brand-navy hover:border-brand-navy')
              }
            >
              {mobileSearchOpen ? (
                <>
                  <span>Đóng</span>
                  <ChevronUp size={14} />
                </>
              ) : (
                <>
                  <span>Sửa</span>
                  <ChevronDown size={14} />
                </>
              )}
            </button>
          </div>
        </div>

        <div className={mobileSearchOpen ? 'mt-2 block max-h-[calc(100dvh-84px)] overflow-y-auto lg:mt-0 lg:max-h-none lg:overflow-visible' : 'hidden lg:block'}>
          <HotelSearchForm
            className="mx-1 sm:mx-2 !shadow-[0_14px_34px_-16px_rgba(15,23,42,0.18)]"
            values={new URLSearchParams(search.values.fields)}
            onChange={updateMany}
            availableAmenities={availableAmenities}
            maxPriceOptions={priceOptions}
            hideFilters
            leadingAction={
              <button
                type="button"
                aria-label="Mở menu điều hướng"
                title="Menu điều hướng"
                onClick={() => openNavDrawer(true)}
                className="hidden h-[48px] w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-brand-navy transition hover:border-brand-navy hover:bg-brand-navy-soft lg:inline-flex"
              >
                <Menu size={19} />
              </button>
            }
            onSubmit={event => {
              event.preventDefault()
              setMobileSearchOpen(false)
              applySearch({ ...search.values.fields, ...hotelSearchParams(search.values.destination, keyword) })
            }}
            destination={
              <HotelDestinationSearch
                value={keyword}
                onChange={setKeyword}
                onSelect={selectDestination}
                hotels={hotels}
                isLoading={hotelsQuery.isPending}
                hasError={Boolean(hotelsQuery.error)}
                onRetry={() => void hotelsQuery.refetch()}
              />
            }
          />
        </div>
      </div>

      {topCities.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
          <span className="mr-1 text-slate-500">Điểm đến nổi bật</span>
          {topCities.map(place => (
            <button
              key={place}
              type="button"
              className={
                'rounded-full border px-3.5 py-1.5 font-medium transition ' +
                (appliedDestination?.kind === 'city' && appliedDestination.city === place
                  ? 'border-brand-navy bg-brand-navy text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy hover:bg-brand-navy-soft hover:text-brand-navy')
              }
              onClick={() => applyInstantFilter({ city: place, placeId: '', lat: '', lng: '', label: '' })}
            >
              {place}
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 flex items-center justify-between lg:hidden">
        <Button
          type="button"
          variant={mobileFiltersOpen ? 'default' : 'secondary'}
          size="sm"
          className="rounded-full"
          aria-expanded={mobileFiltersOpen}
          onClick={() => setMobileFiltersOpen(open => !open)}
        >
          <SlidersHorizontal size={15} />
          Bộ lọc &amp; Giá{activeFilterCount ? ` (${activeFilterCount})` : ''}
        </Button>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside
          aria-label="Bộ lọc khách sạn"
          style={
            {
              '--hotels-sidebar-top': `${searchBarHeight + 16}px`,
              '--hotels-sidebar-max-h': `calc(100vh - ${searchBarHeight + 32}px)`,
            } as CSSProperties
          }
          className={
            'rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.08)] [scrollbar-width:thin] lg:sticky lg:top-[var(--hotels-sidebar-top)] lg:max-h-[var(--hotels-sidebar-max-h)] lg:block lg:overflow-y-auto ' +
            (mobileFiltersOpen ? 'block' : 'hidden')
          }
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
            <h2 className="flex items-center gap-2 text-base font-bold text-brand-navy">
              <SlidersHorizontal size={16} className="text-brand-navy" />
              Bộ lọc
            </h2>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-navy hover:underline"
              >
                <RotateCcw size={12} />
                Xóa tất cả
              </button>
            )}
          </div>

          <div className="border-b border-slate-100 py-4">
            <div className="mb-2 flex items-center justify-between gap-2 text-sm">
              <span className="whitespace-nowrap font-semibold text-slate-800">Ngân sách / đêm</span>
              <span className="whitespace-nowrap text-xs font-semibold text-brand-navy tabular-nums">
                {maxPrice > 0 ? currency(maxPrice) : 'Không giới hạn'}
              </span>
            </div>
            <input
              type="range"
              aria-label="Giá tối đa / phòng / đêm"
              min={sliderMin}
              max={Math.max(sliderMin + sliderStep, sliderMax)}
              step={sliderStep}
              value={maxPrice > 0 ? Math.min(Math.max(maxPrice, sliderMin), Math.max(sliderMin + sliderStep, sliderMax)) : Math.max(sliderMin + sliderStep, sliderMax)}
              onChange={event => {
                const value = Number(event.target.value)
                applyInstantFilter({ maxPrice: value >= sliderMax ? '' : String(value) })
              }}
              className="!mt-2 !h-2 !min-h-0 w-full cursor-pointer !border-0 !bg-transparent !p-0 !shadow-none accent-brand-navy"
            />
            <div className="mt-1 flex justify-between text-[11px] text-slate-500 tabular-nums">
              <span>{currency(sliderMin)}</span>
              <span>{currency(sliderMax)}</span>
            </div>
            {quickPricePresets.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Mức giá tối đa nhanh">
                <button
                  type="button"
                  aria-pressed={maxPrice === 0}
                  onClick={() => applyInstantFilter({ maxPrice: '' })}
                  className={
                    'rounded-full border px-2.5 py-1 text-[11px] font-medium transition ' +
                    (maxPrice === 0
                      ? 'border-brand-navy bg-brand-navy text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy hover:text-brand-navy')
                  }
                >
                  Tất cả
                </button>
                {quickPricePresets.map(preset => {
                  const active = maxPrice === preset
                  return (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={active}
                      onClick={() => applyInstantFilter({ maxPrice: active ? '' : String(preset) })}
                      className={
                        'rounded-full border px-2.5 py-1 text-[11px] font-medium transition tabular-nums ' +
                        (active
                          ? 'border-brand-navy bg-brand-navy text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy hover:text-brand-navy')
                      }
                    >
                      ≤ {currency(preset)}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="border-b border-slate-100 py-4">
            <h3 className="mb-2.5 text-sm font-semibold text-slate-800">Hạng sao khách sạn</h3>
            <div className="flex flex-wrap gap-1.5">
              {[
                { value: 0, label: 'Tất cả' },
                { value: 3, label: '3 sao+' },
                { value: 4, label: '4 sao+' },
                { value: 5, label: '5 sao' },
              ].map(option => {
                const active = stars === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => applyInstantFilter({ stars: option.value ? String(option.value) : '' })}
                    className={
                      'inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition tabular-nums ' +
                      (active
                        ? 'border-brand-navy bg-brand-navy text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy hover:text-brand-navy')
                    }
                  >
                    {option.value > 0 && <Star size={12} fill="currentColor" className={active ? 'text-white' : 'text-brand-amber'} />}
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-b border-slate-100 py-4">
            <h3 className="mb-2.5 text-sm font-semibold text-slate-800">Điểm đánh giá từ khách</h3>
            <div className="flex flex-wrap gap-1.5">
              {[
                { value: 0, label: 'Tất cả' },
                { value: 3, label: '3.0/5+' },
                { value: 4, label: '4.0/5+' },
                { value: 4.5, label: '4.5/5+' },
              ].map(option => {
                const active = minRating === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => applyInstantFilter({ minRating: option.value ? String(option.value) : '' })}
                    className={
                      'rounded-full border px-3 py-1.5 text-xs font-medium transition tabular-nums ' +
                      (active
                        ? 'border-brand-navy bg-brand-navy text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy hover:text-brand-navy')
                    }
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>

          {availableAmenities.length > 0 && (
            <div className="pt-4">
              <h3 className="mb-2.5 text-sm font-semibold text-slate-800">Tiện nghi</h3>
              <div className="space-y-1.5">
                {availableAmenities.map(amenity => {
                  const checked = selectedAmenities.includes(amenity)
                  return (
                    <button
                      key={amenity}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleAmenityFilter(amenity)}
                      className={
                        'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium transition ' +
                        (checked ? 'bg-brand-navy-soft text-brand-navy' : 'text-slate-600 hover:bg-slate-50')
                      }
                    >
                      <span
                        className={
                          'flex h-4 w-4 shrink-0 items-center justify-center rounded border ' +
                          (checked ? 'border-brand-navy bg-brand-navy text-white' : 'border-slate-300 bg-white')
                        }
                      >
                        {checked && <Check size={11} strokeWidth={2.5} />}
                      </span>
                      <span className="truncate">{amenity}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </aside>

        <div className="min-w-0">
          {appliedDestination?.kind === 'nearby' && (
            <p className="mb-4 flex items-center gap-2 text-sm text-slate-600">
              <MapPin size={16} className="shrink-0 text-brand-teal" />
              Khách sạn có thông tin vị trí trong phạm vi {NEARBY_HOTEL_RADIUS_KM} km quanh bạn.
            </p>
          )}

          {!validDates ? (
            <Feedback kind="error" message="Ngày trả phòng phải sau ngày nhận phòng và ngày nhận phòng không được ở quá khứ." />
          ) : isSearching ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={errorMessage(error)} />
          ) : availabilityQuery.isError || guestPoliciesQuery.isError ? (
            <ErrorState
              message={errorMessage(availabilityQuery.error ?? guestPoliciesQuery.error)}
              retry={() => {
                void availabilityQuery.refetch()
                void guestPoliciesQuery.refetch()
              }}
            />
          ) : items.length ? (
            <>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xl font-bold tracking-tight text-brand-navy tabular-nums">{items.length} khách sạn phù hợp</p>
                  <p className="mt-1 text-sm text-slate-500 tabular-nums">
                    {searchLabel} · {day(checkIn)} – {day(checkOut)} · {adults} người lớn, {children} trẻ em · {rooms} phòng
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                  <span>Sắp xếp</span>
                  <select
                    aria-label="Sắp xếp khách sạn"
                    value={sort}
                    onChange={event => applyInstantFilter({ sort: event.target.value })}
                    className="!mt-0 !min-h-0 !w-auto !rounded-full !border-slate-200 !py-1.5 !pl-3 !pr-7 !text-xs !font-semibold !text-brand-navy"
                  >
                    <option value="recommended">Đề xuất phù hợp</option>
                    <option value="price-asc">Giá thấp trước</option>
                    <option value="price-desc">Giá cao trước</option>
                    <option value="rating">Đánh giá cao</option>
                    <option value="stars">Hạng sao cao</option>
                  </select>
                </label>
              </div>

              {activeFilterCount > 0 && (
                <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
                  {stars > 0 && (
                    <button type="button" onClick={() => applyInstantFilter({ stars: '' })} className="inline-flex items-center gap-1 rounded-full bg-brand-navy-soft px-3 py-1 font-semibold text-brand-navy hover:bg-brand-navy hover:text-white">
                      Từ {stars} sao <X size={12} />
                    </button>
                  )}
                  {minRating > 0 && (
                    <button type="button" onClick={() => applyInstantFilter({ minRating: '' })} className="inline-flex items-center gap-1 rounded-full bg-brand-navy-soft px-3 py-1 font-semibold text-brand-navy hover:bg-brand-navy hover:text-white">
                      Đánh giá {minRating}+ <X size={12} />
                    </button>
                  )}
                  {maxPrice > 0 && (
                    <button type="button" onClick={() => applyInstantFilter({ maxPrice: '' })} className="inline-flex items-center gap-1 rounded-full bg-brand-navy-soft px-3 py-1 font-semibold text-brand-navy hover:bg-brand-navy hover:text-white tabular-nums">
                      Tối đa {currency(maxPrice)} <X size={12} />
                    </button>
                  )}
                  {selectedAmenities.map(amenity => (
                    <button key={amenity} type="button" onClick={() => toggleAmenityFilter(amenity)} className="inline-flex items-center gap-1 rounded-full bg-brand-navy-soft px-3 py-1 font-semibold text-brand-navy hover:bg-brand-navy hover:text-white">
                      {amenity} <X size={12} />
                    </button>
                  ))}
                </div>
              )}

              <div id="hotel-results" className="grid scroll-mt-6 gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {visibleItems.map(({ hotel, price }) => (
              <HotelCard
                key={hotel.id}
                item={hotel}
                price={price!}
                search={params.toString() ? '?' + params.toString() : ''}
              />
            ))}
          </div>
          <div className="mt-7 flex flex-col items-center justify-between gap-4 border-t border-slate-100 pt-5 sm:flex-row">
            <p className="text-sm text-slate-500" aria-live="polite">
              Đang hiển thị {firstVisibleItem}-{lastVisibleItem} trên {items.length} khách sạn
            </p>
            {totalPages > 1 && (
              <nav aria-label="Phân trang khách sạn" className="flex flex-wrap items-center justify-center gap-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label="Trang trước"
                  disabled={currentPage === 1}
                  onClick={() => goToPage(currentPage - 1)}
                >
                  <ChevronLeft size={16} />
                  Trước
                </Button>
                {pageTokens.map(token =>
                  typeof token === 'number' ? (
                    <Button
                      key={token}
                      type="button"
                      variant={token === currentPage ? 'default' : 'ghost'}
                      size="sm"
                      aria-label={`Trang ${token}`}
                      aria-current={token === currentPage ? 'page' : undefined}
                      onClick={() => goToPage(token)}
                    >
                      {token}
                    </Button>
                  ) : (
                    <span key={token} aria-hidden="true" className="px-1 text-slate-400">...</span>
                  ),
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label="Trang sau"
                  disabled={currentPage === totalPages}
                  onClick={() => goToPage(currentPage + 1)}
                >
                  Sau
                  <ChevronRight size={16} />
                </Button>
              </nav>
            )}
          </div>
        </>
      ) : (
        <EmptyState
          title={appliedDestination?.kind === 'nearby' ? 'Không tìm thấy khách sạn gần bạn' : 'Không có khách sạn phù hợp'}
          description={
            appliedDestination?.kind === 'nearby'
              ? 'Chỉ khách sạn đã cập nhật vị trí và nằm trong phạm vi 50 km mới xuất hiện. Bạn có thể tìm theo thành phố hoặc điều chỉnh ngày và bộ lọc.'
              : 'Thử tăng số phòng, thay đổi ngày lưu trú hoặc nới bộ lọc.'
          }
          action={
            <Button variant="secondary" onClick={() => { search.reset(); setParams({}) }}>
              Đặt lại tìm kiếm
            </Button>
          }
        />
      )}
        </div>
      </div>
    </div>
  )
}
