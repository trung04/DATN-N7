import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, MapPin, Sparkles } from 'lucide-react'
import { EmptyState, ErrorState, Feedback, LoadingState } from '@/components/common'
import { HotelDestinationSearch } from '@/components/hotel-destination-search'
import { HotelSearchForm } from '@/components/hotel-search-form'
import { Button } from '@/components/ui/button'
import { usePublicHotelsCatalog, usePublicPlace, usePublicRoomsCatalog } from '@/hooks/data'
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
import { day, errorMessage, nights, todayPlus } from '@/lib/utils'
import { isMock, repo } from '@/services'
import { api } from '@/services/api/client'
import { HotelCard } from '../components/hotel-card'
import { HOTELS_PER_PAGE, hotelPageTokens, MAX_SEARCH_CHILDREN } from '../components/hotel-display'

export function HotelsPage() {
  const [params, setParams] = useSearchParams()
  const hotelsQuery = usePublicHotelsCatalog()
  const roomsQuery = usePublicRoomsCatalog()
  const placeId = params.get('placeId') ?? ''
  const selectedPlaceQuery = usePublicPlace(placeId || undefined)
  const hotels = useMemo(() => hotelsQuery.data ?? [], [hotelsQuery.data])
  const allRooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data])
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

  const mockAvailabilityQuery = useQuery({
    queryKey: ['mock-availability', 'hotels-page'],
    queryFn: async () => (await repo.publicData()).availability,
    enabled: isMock,
    staleTime: 5 * 60 * 1000,
  })
  const availabilityQuery = useQuery({
    queryKey: ['room-availability', 'all-hotels', checkIn, checkOut],
    queryFn: () => api.searchRoomAvailability({ checkInDate: checkIn, checkOutDate: checkOut }),
    enabled: !isMock && validDates,
  })
  const guestPoliciesQuery = useQuery({
    queryKey: ['room-guest-policies', 'hotel-search', hotelIds],
    queryFn: () => api.roomGuestPolicies(hotelIds),
    enabled: !isMock && hotelIds.length > 0,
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
      isMock
        ? { checkIn, checkOut, inventory: mockAvailabilityQuery.data ?? [] }
        : { roomIds: availabilityQuery.data?.availableRoomIds ?? [] },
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
    checkIn,
    checkOut,
    adults,
    rooms,
    childAges,
    stars,
    minRating,
    maxPrice,
    sort,
    selectedAmenities,
    mockAvailabilityQuery.data,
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
  const isSearching = isLoading
    || (isMock ? mockAvailabilityQuery.isPending : (availabilityQuery.isPending || guestPoliciesQuery.isPending))

  return (
    <div className="container-app section-pad !pt-8">
      <section className="relative min-h-[230px] overflow-hidden rounded-[24px] bg-[#183c50] text-white sm:min-h-[280px]">
        <img src={travelImage(city || 'Đà Nẵng')} alt="Cảnh quan điểm đến" className="absolute inset-0 h-full w-full object-cover opacity-65" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#102d3c]/90 via-[#143c4b]/65 to-[#143c4b]/10" />
        <div className="relative max-w-2xl px-6 py-9 sm:px-10 sm:py-12">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold tracking-wide text-white/90 backdrop-blur-sm">
            <Sparkles size={14} /> HÀNH TRÌNH VIỆT · LƯU TRÚ
          </span>
          <h1 className="mt-4 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl">
            Tìm nơi nghỉ phù hợp cho chuyến đi
          </h1>
          <p className="mt-3 max-w-lg text-sm leading-6 text-white/85 sm:text-base">
            So sánh phòng còn trống theo ngày, số khách và độ tuổi của trẻ em.
          </p>
        </div>
      </section>

      <HotelSearchForm
        className="mx-1 -mt-7 mb-7 sm:mx-4"
        values={new URLSearchParams(search.values.fields)}
        onChange={updateMany}
        availableAmenities={availableAmenities}
        showSort
        onSubmit={event => {
          event.preventDefault()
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

      <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
        <span className="mr-1 text-slate-500">Điểm đến nổi bật</span>
        {['Đà Nẵng', 'Đà Lạt', 'Huế'].map(place => (
          <button
            key={place}
            type="button"
            className="rounded-full border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-600 transition hover:border-[#176b70] hover:text-[#10545b]"
            onClick={() => selectDestination({ kind: 'city', label: place, city: place })}
          >
            {place}
          </button>
        ))}
      </div>

      {appliedDestination?.kind === 'nearby' && (
        <p className="mb-4 flex items-center gap-2 text-sm text-slate-600">
          <MapPin size={16} className="shrink-0 text-[#176b70]" />
          Khách sạn có thông tin vị trí trong phạm vi {NEARBY_HOTEL_RADIUS_KM} km quanh bạn.
        </p>
      )}

      {!validDates ? (
        <Feedback kind="error" message="Ngày trả phòng phải sau ngày nhận phòng và ngày nhận phòng không được ở quá khứ." />
      ) : isSearching ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={errorMessage(error)} />
      ) : !isMock && (availabilityQuery.isError || guestPoliciesQuery.isError) ? (
        <ErrorState
          message={errorMessage(availabilityQuery.error ?? guestPoliciesQuery.error)}
          retry={() => {
            void availabilityQuery.refetch()
            void guestPoliciesQuery.refetch()
          }}
        />
      ) : items.length ? (
        <>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <p className="text-xl font-semibold tracking-tight text-slate-800">{items.length} khách sạn phù hợp</p>
              <p className="mt-1 text-sm text-slate-500">
                {searchLabel} · {day(checkIn)} – {day(checkOut)} · {adults} người lớn, {children} trẻ em · {rooms} phòng
              </p>
            </div>
          </div>
          <div id="hotel-results" className="grid scroll-mt-6 gap-5 sm:grid-cols-2 lg:grid-cols-4">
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
  )
}
