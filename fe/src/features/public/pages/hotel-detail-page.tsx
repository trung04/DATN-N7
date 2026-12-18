import { lazy, Suspense } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { MapPin } from 'lucide-react'
import { AppErrorBoundary } from '@/app/error-boundary'
import { CancellationPolicyTerms } from '@/components/cancellation-policy-terms'
import { EmptyState, ErrorState, Feedback, LoadingState, PageHeader } from '@/components/common'
import { BackLink } from '@/components/shared/back-link'
import { Button } from '@/components/ui/button'
import { usePublicHotel, usePublicHotelRooms } from '@/hooks/data'
import { findMatchingRoomGroups, readChildAges, readRequestedRoomCount } from '@/lib/room-occupancy'
import { errorMessage, nights, todayPlus } from '@/lib/utils'
import { isMock, repo } from '@/services'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { FavoriteButton } from '../components/favorite-button'
import { HotelImage } from '../components/hotel-card'
import { hotelDisplayName, MAX_SEARCH_CHILDREN } from '../components/hotel-display'
import { HotelReviews } from '../HotelReviews'
import { RoomTypePicker } from '../RoomTypePicker'

const LazyDestinationMap = lazy(() =>
  import('../destination-map').then(module => ({ default: module.DestinationMap })),
)

export function HotelDetailPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const hotelQuery = usePublicHotel(id)
  const roomsQuery = usePublicHotelRooms(id)
  const mockCatalogQuery = useQuery({
    queryKey: queryKeys.catalog,
    queryFn: repo.publicData,
    enabled: isMock && Boolean(id),
  })
  const isLoading = Boolean(id) && (hotelQuery.isPending || roomsQuery.isPending || (isMock && mockCatalogQuery.isPending))
  const isNotFound = (hotelQuery.error as { status?: number } | null)?.status === 404
  const error = isNotFound ? null : (hotelQuery.error ?? roomsQuery.error ?? (isMock ? mockCatalogQuery.error : null))
  const reviewSummary = useQuery({
    queryKey: ['public-review-summary', id],
    queryFn: () => api.publicReviewSummary(id!),
    enabled: Boolean(id) && !isMock,
  })
  const checkIn = params.get('checkIn') ?? todayPlus(7)
  const checkOut = params.get('checkOut') ?? todayPlus(9)
  const adults = Math.max(1, Math.min(12, Math.trunc(Number(params.get('adults'))) || 2))
  const children = Math.max(0, Math.min(MAX_SEARCH_CHILDREN, Number(params.get('children')) || 0))
  const childAges = readChildAges(params.get('childAges'), children)
  const requestedRooms = readRequestedRoomCount(params.get('rooms'))
  const back = '/hotels' + (params.toString() ? '?' + params.toString() : '')

  const availabilityQuery = useQuery({
    queryKey: ['room-availability', id, checkIn, checkOut],
    queryFn: () => api.searchRoomAvailability({ hotelId: id!, checkInDate: checkIn, checkOutDate: checkOut }),
    enabled: Boolean(id) && !isMock && checkIn >= todayPlus(0) && nights(checkIn, checkOut) > 0,
  })
  const guestPoliciesQuery = useQuery({
    queryKey: ['room-guest-policies', id],
    queryFn: () => api.roomGuestPolicies(id!),
    enabled: Boolean(id) && !isMock,
    staleTime: 5 * 60 * 1000,
  })
  const cancellationScheduleQuery = useQuery({
    queryKey: ['cancellation-policy-schedule', id],
    queryFn: () => api.cancellationPolicySchedule(id!),
    enabled: Boolean(id) && !isMock,
  })

  if (isLoading) return <LoadingState />
  if (!isMock && checkIn >= todayPlus(0) && nights(checkIn, checkOut) > 0 && availabilityQuery.isPending) {
    return <LoadingState />
  }
  if (!isMock && guestPoliciesQuery.isPending) return <LoadingState />
  if (error) return <div className="container-app section-pad"><ErrorState message={errorMessage(error)} /></div>
  if (!isMock && availabilityQuery.isError) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(availabilityQuery.error)} retry={() => { void availabilityQuery.refetch() }} />
      </div>
    )
  }
  if (!isMock && guestPoliciesQuery.isError) {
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
    isMock
      ? { checkIn, checkOut, inventory: mockCatalogQuery.data?.availability ?? [] }
      : { roomIds: availabilityQuery.data?.availableRoomIds ?? [] },
    { requestedRooms, adults, childAges },
    guestPolicies,
  )
  const mockReviews = isMock ? (mockCatalogQuery.data?.reviews ?? []).filter(review => review.hotelId === id && review.status === 'VISIBLE') : []

  return (
    <div className="container-app section-pad">
      <BackLink to={back} className="font-normal">Quay lại kết quả tìm kiếm</BackLink>
      <div className="mt-5 grid gap-8 lg:grid-cols-[1.1fr_.9fr]">
        <HotelImage hotel={hotel} className="rounded-xl" />
        <div>
          <div className="text-sm font-semibold text-[#1E3A5F]">
            {hotel.stars} sao ·{' '}
            {reviewSummary.data
              ? `${reviewSummary.data.averageRating.toFixed(1)} (${reviewSummary.data.visibleCount} đánh giá)`
              : hotel.rating
                ? `Đánh giá ${hotel.rating}`
                : 'Chưa có đánh giá'}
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
          {isMock ? (
            <p className="mt-5 text-sm text-slate-600">
              <strong>Chính sách hủy:</strong> {hotel.cancellationPolicy}
            </p>
          ) : cancellationScheduleQuery.data?.complete ? (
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
        <RoomTypePicker
          hotel={hotel}
          groups={matchingGroups}
          checkIn={checkIn}
          checkOut={checkOut}
          adults={adults}
          children={children}
          childAges={childAges}
          guestPolicies={guestPolicies}
          isMock={isMock}
        />
      </div>
      <HotelReviews key={hotel.id} hotelId={hotel.id} mockReviews={mockReviews} />
    </div>
  )
}
