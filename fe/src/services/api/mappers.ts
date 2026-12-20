import { hasValidCoordinates } from '@/lib/coordinates'
import type {
  Booking,
  Destination,
  Hotel,
  HotelRoomSummary,
  Payment,
  Refund,
  ReviewSummary,
  Role,
  RoomType,
  User,
} from '@/types/domain'
import { apiAssetUrl } from './http'
import type {
  BackendBooking,
  BackendHotel,
  BackendPlace,
  BackendRoom,
  BackendUser,
} from './types'

const placeCategoryLabels: Record<string, string> = {
  ATTRACTION: 'Điểm tham quan',
  RESTAURANT: 'Nhà hàng',
  HOTEL: 'Khách sạn',
}

const roleMap: Record<BackendUser['role'], Role> = {
  TOURIST: 'tourist',
  HOTEL_OWNER: 'partner',
  ADMIN: 'admin',
}

export function chunkIds(ids: readonly string[], chunkSize = 100): string[][] {
  const uniqueIds = [...new Set(ids)]
  const chunks: string[][] = []
  for (let index = 0; index < uniqueIds.length; index += chunkSize) {
    chunks.push(uniqueIds.slice(index, index + chunkSize))
  }
  return chunks
}

export function toDateTimeInput(value: string): string {
  const localDate = new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60_000)
  return localDate.toISOString().slice(0, 16)
}

export function toBackendTime(value: string): string {
  return new Date(value).toISOString()
}

function mapBookingStatus(booking: BackendBooking): Booking['status'] {
  if (booking.bookingStatus === 'CANCELLED') return 'CANCELLED'
  if (booking.bookingStatus === 'COMPLETED') return 'COMPLETED'
  if (booking.bookingStatus === 'CONFIRMED') return 'CONFIRMED'
  if (booking.paymentStatus === 'EXPIRED' || Date.parse(booking.reservationExpiresAt) <= Date.now()) {
    return 'EXPIRED'
  }
  return 'PENDING_PAYMENT'
}

export function mapBackendBooking(booking: BackendBooking): Booking {
  const firstRoom = booking.roomItems[0]
  const nightCount = Math.max(1, firstRoom?.numberOfNights ?? 1)
  const nightlyTotal = booking.totalAmount / nightCount
  const roomTypes = [...new Set(booking.roomItems.map(item => item.roomTypeSnapshot).filter(Boolean))]
  return {
    id: booking.id,
    bookingCode: booking.bookingCode,
    userId: booking.touristId,
    hotelId: booking.hotelId,
    ...(booking.hotelName ? { hotelName: booking.hotelName } : {}),
    roomId: firstRoom?.roomId ?? '',
    roomIds: booking.roomItems.map(room => room.roomId),
    roomTypes,
    bookedRooms: booking.roomItems.map(item => ({
      roomId: item.roomId,
      name: item.roomTypeSnapshot || 'Phòng',
      roomNumber: item.roomNumberSnapshot,
    })),
    roomGuests: booking.roomItems.flatMap(room => (
      room.adultCount === null || room.adultCount === undefined
        ? []
        : [{ roomId: room.roomId, adultCount: room.adultCount, childAges: (room.childGuests ?? []).map(child => child.ageAtCheckIn) }]
    )),
    checkIn: booking.checkInDate,
    checkOut: booking.checkOutDate,
    rooms: booking.roomItems.length,
    adults: booking.adultCount,
    children: booking.childCount,
    guestName: booking.guestName,
    guestEmail: booking.guestEmail,
    guestPhone: booking.guestPhone,
    specialRequest: booking.specialRequests ?? '',
    total: booking.totalAmount,
    nightlyPrices: Array.from({ length: nightCount }, () => nightlyTotal),
    status: mapBookingStatus(booking),
    holdExpiresAt: booking.paymentExpiresAt ?? booking.reservationExpiresAt,
    createdAt: booking.createdAt,
    ...(booking.cancelledAt ? { cancelledAt: booking.cancelledAt } : {}),
    ...(booking.cancellationFeeAmount !== null ? { cancellationFee: booking.cancellationFeeAmount } : {}),
    policySnapshot: booking.cancellationDescriptionSnapshot ?? 'Chính sách hủy sẽ được áp dụng theo quy định của khách sạn tại thời điểm hủy.',
    policyTermsSnapshot: { freeUntilHours: 0, lateFeeRate: 0, checkInHour: 14 },
    cancellationAllowedNow: booking.cancellationAllowedNow,
    cancellationUnavailableReason: booking.cancellationUnavailableReason,
    cancellationFeeAmountNow: booking.cancellationFeeAmountNow,
    cancellationPolicySnapshot: booking.cancellationPolicySnapshot ?? undefined,
    cancellationRulesSnapshot: booking.cancellationPolicySnapshot?.rules,
  }
}

export function mapBackendPayment(booking: BackendBooking): Payment {
  const status = booking.paymentStatus === 'PAYMENT_PENDING' ? 'PROCESSING' : booking.paymentStatus
  return {
    id: booking.paymentTransactionId ?? booking.id,
    bookingId: booking.id,
    status,
    amount: booking.amount,
    createdAt: booking.paymentCreatedAt ?? booking.createdAt,
    ...(booking.paymentTransactionId ? { reference: booking.paymentTransactionId } : {}),
  }
}

export function mapBackendRefund(booking: BackendBooking): Refund | null {
  if (booking.refundStatus === 'NONE' || booking.refundAmount === null) return null
  return {
    id: booking.refundTransactionId ?? booking.id,
    bookingId: booking.id,
    status: booking.refundStatus,
    amount: booking.refundAmount,
    createdAt: booking.refundRequestedAt ?? booking.createdAt,
    ...(booking.refundStatus === 'PENDING' && booking.paymentProvider === 'PAYOS' && booking.hasRefundDestination === false
      ? { needsDestinationVerification: true }
      : {}),
    ...(booking.refundFailureReason ? { failureReason: booking.refundFailureReason } : {}),
    ...(booking.refundFailedAt ? { failedAt: booking.refundFailedAt } : {}),
    ...(booking.refundTransactionId ? { reference: booking.refundTransactionId } : {}),
  }
}

export function mapBackendUser(user: BackendUser): User {
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ')
  return {
    id: user.id,
    name: user.displayName || fullName || user.username,
    email: user.email,
    role: roleMap[user.role],
    phone: user.phoneNumber ?? undefined,
    verified: user.isEmailVerified,
    googleAccountLinked: user.googleAccountLinked ?? false,
    isTwoFactorEnabled: user.isTwoFactorEnabled ?? false,
    ...(user.dateOfBirth !== undefined ? { dateOfBirth: user.dateOfBirth } : {}),
    ...(user.gender !== undefined ? { gender: user.gender } : {}),
    ...(user.bio !== undefined ? { bio: user.bio } : {}),
  }
}

export function mapBackendRoom(room: BackendRoom): RoomType {
  return {
    id: room.id,
    hotelId: room.hotelId,
    name: room.roomType,
    ...(room.imageUrl ? { image: apiAssetUrl(room.imageUrl) } : {}),
    description: room.description ?? '',
    capacity: room.maxOccupancy,
    area: room.areaM2 ?? 0,
    bed: '',
    basePrice: room.pricePerNight,
    amenities: room.amenities.map(amenity => amenity.name),
    roomNumber: room.roomNumber,
    operationalStatus: room.operationalStatus,
  }
}

export function mapBackendHotel(
  hotel: BackendHotel,
  hotelRooms: RoomType[] = [],
  rating?: ReviewSummary,
  roomSummary?: HotelRoomSummary,
): Hotel {
  const addressParts = hotel.address.split(',').map(part => part.trim()).filter(Boolean)
  const minPrice = roomSummary?.minPricePerNight
    ?? (hotelRooms.length ? Math.min(...hotelRooms.map(room => room.basePrice)) : undefined)
  return {
    id: hotel.id,
    ...(hotel.placeId ? { placeId: hotel.placeId } : {}),
    ...(hasValidCoordinates(hotel.latitude, hotel.longitude) ? { lat: hotel.latitude!, lng: hotel.longitude! } : {}),
    name: hotel.name,
    city: addressParts.at(-1) ?? hotel.address,
    area: addressParts.length >= 2 ? addressParts.at(-2) ?? '' : '',
    address: hotel.address,
    description: hotel.description ?? '',
    stars: hotel.starRating ?? 0,
    rating: rating?.visibleCount ? rating.averageRating : undefined,
    ...(minPrice !== undefined ? { minPrice } : {}),
    image: hotel.images?.[0] ? apiAssetUrl(hotel.images[0].url) : undefined,
    imageIllustrative: hotel.images?.[0]?.illustrative ?? false,
    amenities: roomSummary ? roomSummary.amenities : [...new Set(hotelRooms.flatMap(room => room.amenities))],
    partnerId: '',
    cancellationPolicy: 'Chính sách phí được xác định khi hủy đơn đặt phòng.',
    cancellationTerms: {
      freeUntilHours: 0,
      lateFeeRate: 0,
      checkInHour: Number.parseInt(hotel.checkInTime.slice(0, 2), 10),
    },
  }
}

export function mapBackendPlace(place: BackendPlace): Destination {
  const normalizedCategories = (place.categories ?? []).map(entry => ({
    code: entry.code,
    name: entry.name?.trim() || placeCategoryLabels[entry.code] || entry.code,
  }))
  const primaryCategory =
    normalizedCategories[0]?.name
    ?? (place.category ? placeCategoryLabels[place.category] ?? place.category : 'Điểm tham quan')
  const mappedImages = place.images?.map(image => ({
    ...image,
    imageUrl: apiAssetUrl(image.imageUrl),
  }))

  return {
    id: place.id,
    name: place.name,
    city: place.city ?? '',
    region: place.address ?? place.city ?? '',
    category: primaryCategory,
    ...(normalizedCategories.length ? { categories: normalizedCategories } : {}),
    description: place.description ?? '',
    tags: place.tags ?? [],
    price: place.price?.isFree ? 0 : place.price?.minPrice ?? 0,
    ...(place.referencePrices ? { referencePrices: place.referencePrices } : {}),
    ...(place.averageRating !== undefined ? { rating: place.averageRating } : {}),
    ...(place.reviewCount !== undefined ? { reviewCount: place.reviewCount } : {}),
    ...(place.estimatedVisitDurationMinutes != null ? { estimatedVisitDurationMinutes: place.estimatedVisitDurationMinutes } : {}),
    ...(place.openingHours?.display ? { openingHours: place.openingHours.display } : {}),
    ...(place.openingHours?.weekly ? { openingHoursWeekly: place.openingHours.weekly } : {}),
    ...(place.latitude != null ? { lat: place.latitude } : {}),
    ...(place.longitude != null ? { lng: place.longitude } : {}),
    ...(place.primaryImageUrl ? { image: apiAssetUrl(place.primaryImageUrl) } : {}),
    ...(mappedImages ? { images: mappedImages } : {}),
    ...(place.aiReason ? { aiReason: place.aiReason } : {}),
  }
}
