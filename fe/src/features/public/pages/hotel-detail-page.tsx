import { lazy, Suspense } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { formatRatingScore, ratingLabel } from '@/lib/rating-display'
import { MapPin, Star } from 'lucide-react'
import { AppErrorBoundary } from '@/app/error-boundary'
import { CancellationPolicyTerms } from '@/components/cancellation-policy-terms'
import { EmptyState, ErrorState, Feedback, LoadingState, PageHeader } from '@/components/common'
import { BackLink } from '@/components/shared/back-link'
import { Button } from '@/components/ui/button'
import { usePublicHotel, usePublicHotelRooms } from '@/hooks/data'
import { findMatchingRoomGroups, readChildAges, readRequestedRoomCount } from '@/lib/room-occupancy'
import { errorMessage, nights, todayPlus } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { FavoriteButton } from '../components/favorite-button'
import { HotelImage } from '../components/hotel-card'
import { hotelDisplayName, MAX_SEARCH_CHILDREN } from '../components/hotel-display'
import { HotelReviews } from '../hotel-reviews'
import { HotelRoomTypePicker } from '../hotel-room-type-picker'

const LazyDestinationMap = lazy(() =>
  import('../destination-map').then(module => ({ default: module.DestinationMap })),
)

export function HotelDetailPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const hotelQuery = usePublicHotel(id)
  const roomsQuery = usePublicHotelRooms(id)
  const isLoading = Boolean(id) && (hotelQuery.isPending || roomsQuery.isPending)
  const isNotFound = (hotelQuery.error as { status?: number } | null)?.status === 404
  const error = isNotFound ? null : (hotelQuery.error ?? roomsQuery.error)
  const reviewSummary = useQuery({
    queryKey: queryKeys.publicReviewSummary(id),
    queryFn: () => api.publicReviewSummary(id!),
    enabled: Boolean(id),
  })
  const checkIn = params.get('checkIn') ?? todayPlus(7)
  const checkOut = params.get('checkOut') ?? todayPlus(9)
  const adults = Math.max(1, Math.min(12, Math.trunc(Number(params.get('adults'))) || 2))
  const children = Math.max(0, Math.min(MAX_SEARCH_CHILDREN, Number(params.get('children')) || 0))
  const childAges = readChildAges(params.get('childAges'), children)
  const requestedRooms = readRequestedRoomCount(params.get('rooms'))
  const back = '/hotels' + (params.toString() ? '?' + params.toString() : '')

  const availabilityQuery = useQuery({
    queryKey: queryKeys.roomAvailability(id, checkIn, checkOut),
    queryFn: () => api.searchRoomAvailability({ hotelId: id!, checkInDate: checkIn, checkOutDate: checkOut }),
    enabled: Boolean(id) && checkIn >= todayPlus(0) && nights(checkIn, checkOut) > 0,
  })
  const guestPoliciesQuery = useQuery({
    queryKey: queryKeys.roomGuestPolicies(id),
    queryFn: () => api.roomGuestPolicies(id!),
    enabled: Boolean(id),
    staleTime: 5 * 60 * 1000,
  })
  const cancellationScheduleQuery = useQuery({
    queryKey: queryKeys.cancellationPolicySchedule(id),
    queryFn: () => api.cancellationPolicySchedule(id!),
    enabled: Boolean(id),
  })

  if (isLoading) return <LoadingState />
  if (checkIn >= todayPlus(0) && nights(checkIn, checkOut) > 0 && availabilityQuery.isPending) {
    return <LoadingState />
  }
  if (guestPoliciesQuery.isPending) return <LoadingState />
  if (error) return <div className="container-app section-pad"><ErrorState message={errorMessage(error)} /></div>
  if (availabilityQuery.isError) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(availabilityQuery.error)} retry={() => { void availabilityQuery.refetch() }} />
      </div>
    )
  }
  if (guestPoliciesQuery.isError) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(guestPoliciesQuery.error)} retry={() => { void guestPoliciesQuery.refetch() }} />
      </div>
    )
  }

  const hotelRecord = hotelQuery.data
  if (!hotelRecord) {
    return (
      <div className="container-app section-pad">
        <EmptyState title="Không tìm thấy khách sạn" action={<Button asChild><Link to="/hotels">Về danh sách</Link></Button>} />
      </div>
    )
  }

  const hotelRooms = roomsQuery.data ?? []
  const hotel = hotelRecord.amenities.length
    ? hotelRecord
    : { ...hotelRecord, amenities: [...new Set(hotelRooms.flatMap(room => room.amenities))] }
  const guestPolicies = guestPoliciesQuery.data ?? []
  const matchingGroups = findMatchingRoomGroups(
    hotelRooms,
    { roomIds: availabilityQuery.data?.availableRoomIds ?? [] },
    { requestedRooms, adults, childAges },
    guestPolicies,
  )

  return (
    <div className="container-app section-pad">
      <BackLink to={back} className="font-normal">Quay lại kết quả tìm kiếm</BackLink>
      <div className="mt-5 grid gap-8 lg:grid-cols-[1.1fr_.9fr]">
        <HotelImage hotel={hotel} className="rounded-xl" />
        <div>
          <div className="flex flex-wrap items-center gap-5 border-b border-slate-100 pb-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Hạng</div>
              <div
                className="mt-0.5 flex items-center gap-0.5"
                aria-label={`Khách sạn hạng ${hotel.stars} sao`}
              >
                {Array.from({ length: Math.max(0, Math.min(5, Math.round(hotel.stars || 0))) }, (_, idx) => (
                  <Star key={idx} size={15} fill="currentColor" className="text-brand-amber" />
                ))}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Điểm đánh giá</div>
              {reviewSummary.data ? (
                <div className="mt-0.5 inline-flex items-center gap-2">
                  <span className="rounded-md bg-brand-navy px-2 py-0.5 text-sm font-bold text-white tabular-nums">
                    {formatRatingScore(reviewSummary.data.averageRating)}
                  </span>
                  <span className="text-sm font-semibold text-slate-700">
                    {ratingLabel(reviewSummary.data.averageRating)}
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    ({reviewSummary.data.visibleCount} đánh giá)
                  </span>
                </div>
              ) : hotel.rating ? (
                <div className="mt-0.5 inline-flex items-center gap-2">
                  <span className="rounded-md bg-brand-navy px-2 py-0.5 text-sm font-bold text-white tabular-nums">
                    {formatRatingScore(hotel.rating)}
                  </span>
                  <span className="text-sm font-semibold text-slate-700">
                    {ratingLabel(hotel.rating)}
                  </span>
                </div>
              ) : (
                <div className="mt-0.5 text-sm font-medium text-slate-400">Chưa có đánh giá</div>
              )}
            </div>
          </div>
          <h1 className="mt-2 text-3xl font-semibold">{hotelDisplayName(hotel)}</h1>
          <p className="mt-2 flex items-center gap-1 text-slate-500">
            <MapPin size={16} />
            {hotel.address}
          </p>
          <p className="mt-5 leading-7 text-slate-700">{hotel.description}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            {hotel.amenities.map(amenity => (
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700" key={amenity}>
                {amenity}
              </span>
            ))}
          </div>
          {cancellationScheduleQuery.data?.complete ? (
            <section className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <h2 className="font-semibold">Chính sách hủy</h2>
              <div className="mt-2 grid gap-2">
                {cancellationScheduleQuery.data.rules.map(rule => (
                  <CancellationPolicyTerms key={rule.id} {...rule} />
                ))}
              </div>
            </section>
          ) : (
            <Feedback kind="error" message={cancellationScheduleQuery.data?.issue ?? 'Chính sách hủy chưa được cấu hình đầy đủ.'} />
          )}
          <div className="mt-5">
            <FavoriteButton id={hotel.id} targetType="HOTEL" />
          </div>
        </div>
      </div>
      <AppErrorBoundary compact title="Không thể hiển thị bản đồ khách sạn">
        <Suspense fallback={<div className="mt-8 h-72 animate-pulse rounded-2xl bg-slate-100" />}>
          <LazyDestinationMap
            emptyMessage="Khách sạn chưa xác nhận vị trí trên bản đồ."
            place={{ id: hotel.id, name: hotelDisplayName(hotel), city: hotel.city, region: hotel.address, lat: hotel.lat, lng: hotel.lng }}
          />
        </Suspense>
      </AppErrorBoundary>
      <div className="mt-12">
        <PageHeader
          title="Chọn loại phòng"
          description={
            `Lưu trú ${checkIn} đến ${checkOut} · ${adults} người lớn, ${children} trẻ em`
            + (childAges.length ? ` (${childAges.join(', ')} tuổi)` : '')
            + ` · ${requestedRooms} phòng`
          }
        />
        <HotelRoomTypePicker
          hotel={hotel}
          groups={matchingGroups}
          checkIn={checkIn}
          checkOut={checkOut}
          adults={adults}
          children={children}
          childAges={childAges}
          guestPolicies={guestPolicies}
        />
      </div>
      <HotelReviews key={hotel.id} hotelId={hotel.id} />
    </div>
  )
}
