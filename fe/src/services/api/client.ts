import type { CancellationPreview } from '@/types/domain'
import type { MapPlacePage, MapPlaceQuery, PlaceImageItem, PlaceReferencePrice, PlaceReviewsResponse, PlaceReviewsSummary, PlaceTaxonomy, PlaceWeeklyOpeningHours, CreatePlaceTaxonomyInput, UpdatePlaceTaxonomyInput, TwoFactorRequired, TwoFactorVerification, TwoFactorSetup, TwoFactorRecoveryCodes, PreferenceOptions } from '@/types/domain'
import type { HotelDocumentUploadInput } from '@/types/domain'
import type { AutomaticSettlementCadence, AutomaticSettlementPreview, AutomaticSettlementSchedule, AutomaticSettlementScheduleInput, BookingSettings, PlatformSettingSection, PlatformSettingValue } from '@/types/domain'
import type { BankOption } from '@/types/domain'
import { DomainError } from '@/lib/errors'
import { hasValidCoordinates } from '@/lib/coordinates'
import { fetchAllPages, type DataPage } from '@/lib/pagination'
import { aiRequestTimeoutMs, apiAssetUrl, apiBaseURL as baseURL, request } from './http'
export { apiAssetUrl }
import type { HotelLocationResult } from '@/lib/hotel-location-search'
import type {
  AdminHotelReviewCommand,
  AdminHotelReviewHistory,
  AdminPlace,
  AdminUser,
  AdminUserPage,
  AdminUserQuery,
  AmenityOption,
  Booking,
  BookingInput,
  BookingListQuery,
  CancellationPolicy,
  CancellationPolicyInput,
  CancellationPolicySchedule,
  CancellationPolicySnapshot,
  CreateAdminUserInput,
  CreateManagedRoomBatchInput,
  Destination,
  Hotel,
  HotelOwnerPage,
  HotelOwnerProfile,
  HotelRoomSummary,
  Itinerary,
  ItineraryRoutingSummary,
  ManagedBooking,
  ManagedRoom,
  ManagedRoomInput,
  ManagedRoomPage,
  Notification,
  PartnerHotel,
  PartnerHotelDocumentInput,
  PartnerHotelInput,
  PartnerHotelPage,
  PartnerHotelQuery,
  Payment,
  PlaceAdminListItem,
  PlaceAdminRequest,
  PlaceCatalogOptions,
  PlannerInput,
  PlannerResult,
  Refund,
  ReportQuery,
  ReportSummary,
  ReportTimeseries,
  Review,
  ReviewManagementQuery,
  ReviewModerationAction,
  ReviewModerationHistory,
  ReviewSummary,
  Role,
  RoomGuestPolicy,
  RoomGuestPolicyInput,
  RoomImage,
  RoomType,
  RoutePreviewRequest,
  SaveItineraryPlanInput,
  SettlementBatch,
  SettlementStatus,
  Stopover,
  TouristBookingQuery,
  TravelActivity,
  TravelChatInput,
  TravelChatResponse,
  TravelPreference,
  TravelPreferenceInput,
  TravelRecommendation,
  UpdateAdminUserInput,
  User,
  UserProfileInput,
} from '@/types/domain'
import type { SettlementBulkInput, SettlementCreationResult, SettlementPreviewDetailsInput, SettlementPreviewInput, SettlementPreviewItem, SettlementPreviewRow } from '@/types/domain'

interface Page<T> { data: T[]; meta: { page: number; limit: number; total: number } }
interface BackendHotel {
  id: string; placeId?: string | null; name: string; description: string | null; address: string
  starRating: number | null; checkInTime: string
  images: PartnerHotel['images']
  latitude?: number | null; longitude?: number | null
}
interface BackendRoom {
  id: string; hotelId: string; maxOccupancy: number; pricePerNight: number
  areaM2?: number | null
  description: string | null; roomType: string; roomNumber: string; imageUrl?: string | null
  operationalStatus: 'AVAILABLE' | 'MAINTENANCE' | 'OUT_OF_SERVICE'
  amenities: Array<{ id: string; code: string; name: string }>
}
interface BackendPlace {
  id: string; name: string; city: string | null; category: string | null
  categories?: Array<{ code: string; name: string }>
  address: string | null; description?: string | null; primaryImageUrl?: string | null
  images?: PlaceImageItem[]
  tags?: string[]; latitude?: number | null; longitude?: number | null
  averageRating?: number; openingHours?: { display?: string; weekly?: PlaceWeeklyOpeningHours } | null
  reviewCount?: number; estimatedVisitDurationMinutes?: number | null
  status?: 'ACTIVE' | 'INACTIVE'
  aiReason?: string | null
  price?: { isFree: boolean; minPrice: number; maxPrice: number; currency: string; pricingUnit?: string; description?: string | null } | null
  referencePrices?: PlaceReferencePrice[]
}
interface BackendPlaceReviewsPage {
  data: Array<{
    id: string
    placeId: string
    userId: string | null
    authorName: string
    isAnonymous: boolean
    rating: number
    content: string
    occurredAt: string
  }>
  meta: { page: number; limit: number; total: number }
  summary: PlaceReviewsSummary
}
const placeCategoryLabels: Record<string, string> = {
  ATTRACTION: 'Điểm tham quan',
  RESTAURANT: 'Nhà hàng',
  HOTEL: 'Khách sạn',
}
interface BackendItinerary {
  id: string; touristUserId: string; name: string; destinationCity: string
  description: string | null; startDate: string; endDate: string; adultCount: number
  childCount: number; budget: number | null; status: 'DRAFT' | 'SAVED' | 'ARCHIVED'
  isAiGenerated: boolean; updatedAt?: string
  routingSummary?: ItineraryRoutingSummary | null
}
interface BackendItineraryPlan {
  itinerary: BackendItinerary
  stopovers: BackendStopover[]
  activities: BackendActivity[]
}
interface BackendStopover {
  id: string; itineraryId: string; placeId: string | null; customName: string | null
  customAddress: string | null; latitude: number | null; longitude: number | null; stopOrder: number
  arrivalTime: string; departureTime: string; description: string | null
}
interface BackendActivity {
  id: string; stopoverId: string; activityOrder: number; name: string
  description: string | null; startTime: string; endTime: string
  estimatedCost: number | null; currency: string
}
interface BackendBooking {
  id: string; hotelId: string; hotelName?: string | null; touristId: string; bookingCode: string
  createdAt: string; checkInDate: string; checkOutDate: string
  adultCount: number; childCount: number; guestName: string; guestEmail: string
  guestPhone: string; specialRequests: string | null
  bookingStatus: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED'
  cancelledAt: string | null; reservationExpiresAt: string
  totalAmount: number; amount: number; paymentStatus: 'PENDING' | 'PAYMENT_PENDING' | 'PAID' | 'FAILED' | 'EXPIRED'
  paymentCreatedAt: string | null; paymentExpiresAt: string | null; paidAt: string | null
  paymentTransactionId: string | null
  cancellationPolicySnapshot: CancellationPolicySnapshot | null
  cancellationAllowedNow: boolean
  cancellationUnavailableReason: string | null
  cancellationFeeAmountNow: number | null
  cancellationDescriptionSnapshot: string | null; cancellationFeeAmount: number | null
  refundAmount: number | null; refundStatus: 'NONE' | 'PENDING' | 'PROCESSING' | 'REFUNDED' | 'FAILED'
  paymentProvider?: ManagedBooking['paymentProvider']; hasRefundDestination?: boolean
  refundRequestedAt: string | null; refundProcessingAt: string | null; refundAttempt: number
  refundFailureReason: string | null; refundFailedAt: string | null
  refundedAt: string | null; refundTransactionId: string | null
  roomItems: Array<{ roomId: string; roomNumberSnapshot: string; roomTypeSnapshot: string; maxOccupancySnapshot: number; adultCount?: number | null; maxAdultsSnapshot?: number | null; maxChildrenSnapshot?: number | null; adultAgeFromSnapshot?: number | null; freeChildMaxAgeSnapshot?: number | null; childSurchargePerNightSnapshot?: number | null; childGuests?: Array<{ ageAtCheckIn: number; surchargePerNightSnapshot: number }>; pricePerNight: number; subtotal?: number; numberOfNights: number }>
}
type BackendBookingPage = Page<BackendBooking>
interface BackendUser {
  id: string
  username: string
  email: string
  firstName: string | null
  lastName: string | null
  displayName: string | null
  phoneNumber: string | null
  dateOfBirth?: string | null
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | 'UNDISCLOSED' | null
  role: 'TOURIST' | 'HOTEL_OWNER' | 'ADMIN'
  isEmailVerified: boolean
  googleAccountLinked?: boolean
  isTwoFactorEnabled?: boolean
  status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' | 'DEACTIVATED'
  createdAt?: string
  updatedAt?: string
  bio?: string | null
}

const roleMap: Record<BackendUser['role'], Role> = {
  TOURIST: 'tourist',
  HOTEL_OWNER: 'partner',
  ADMIN: 'admin',
}

const mapBookingStatus = (booking: BackendBooking): Booking['status'] => {
  if (booking.bookingStatus === 'CANCELLED') return 'CANCELLED'
  if (booking.bookingStatus === 'COMPLETED') return 'COMPLETED'
  if (booking.bookingStatus === 'CONFIRMED') return 'CONFIRMED'
  if (booking.paymentStatus === 'EXPIRED' || Date.parse(booking.reservationExpiresAt) <= Date.now()) return 'EXPIRED'
  return 'PENDING_PAYMENT'
}

export function mapBackendBooking(booking: BackendBooking): Booking {
  const firstRoom = booking.roomItems[0]
  const nights = Math.max(1, firstRoom?.numberOfNights ?? 1)
  const nightlyTotal = booking.totalAmount / nights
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
    roomGuests: booking.roomItems.flatMap(room => room.adultCount === null || room.adultCount === undefined ? [] : [{ roomId: room.roomId, adultCount: room.adultCount, childAges: (room.childGuests ?? []).map(child => child.ageAtCheckIn) }]),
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
    nightlyPrices: Array.from({ length: nights }, () => nightlyTotal),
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

function mapBackendPayment(booking: BackendBooking): Payment {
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

function mapBackendRefund(booking: BackendBooking): Refund | null {
  if (booking.refundStatus === 'NONE' || booking.refundAmount === null) return null
  return {
    id: booking.refundTransactionId ?? booking.id,
    bookingId: booking.id,
    status: booking.refundStatus,
    amount: booking.refundAmount,
    createdAt: booking.refundRequestedAt ?? booking.createdAt,
    ...(booking.refundStatus === 'PENDING' && booking.paymentProvider === 'PAYOS' && booking.hasRefundDestination === false
      ? { needsDestinationVerification: true } : {}),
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

function writePlace(method: 'POST' | 'PATCH', url: string, input: PlaceAdminRequest, image?: File) {
  if (!image) return request<AdminPlace>({ method, url, data: input })
  const data = new FormData()
  data.append('data', JSON.stringify(input))
  data.append('file', image)
  return request<AdminPlace>({ method, url, data, headers: { 'Content-Type': undefined }, timeout: 60000 })
}

function mapBackendRoom(room: BackendRoom): RoomType {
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

function mapBackendHotel(
  hotel: BackendHotel,
  hotelRooms: RoomType[] = [],
  rating?: ReviewSummary,
  roomSummary?: HotelRoomSummary,
): Hotel {
  const address = hotel.address.split(',').map(part => part.trim()).filter(Boolean)
  const minPrice = roomSummary?.minPricePerNight ?? (hotelRooms.length ? Math.min(...hotelRooms.map(room => room.basePrice)) : undefined)
  return {
    id: hotel.id,
    ...(hotel.placeId ? { placeId: hotel.placeId } : {}),
    ...(hasValidCoordinates(hotel.latitude, hotel.longitude) ? { lat: hotel.latitude!, lng: hotel.longitude! } : {}),
    name: hotel.name,
    city: address.at(-1) ?? hotel.address,
    area: address.length >= 2 ? address.at(-2) ?? '' : '',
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

function chunkIds(ids: readonly string[], size = 100): string[][] {
  const unique = [...new Set(ids)]
  const chunks: string[][] = []
  for (let index = 0; index < unique.length; index += size) {
    chunks.push(unique.slice(index, index + size))
  }
  return chunks
}

async function hydrateHotelCards(hotels: BackendHotel[], signal?: AbortSignal): Promise<Hotel[]> {
  if (!hotels.length) return []
  const batches = chunkIds(hotels.map(hotel => hotel.id))
  const [roomPages, ratingPages] = await Promise.all([
    Promise.all(batches.map(batch => request<HotelRoomSummary[]>({
      method: 'GET', url: '/rooms/summaries', params: { hotelIds: batch.join(',') }, signal,
    }))),
    Promise.all(batches.map(batch => request<ReviewSummary[]>({
      method: 'GET', url: '/reviews/summaries', params: { hotelIds: batch.join(',') }, signal,
    }))),
  ])
  const roomSummaries = new Map(roomPages.flat().map(summary => [summary.hotelId, summary]))
  const ratings = new Map(ratingPages.flat().map(summary => [summary.hotelId, summary]))
  return hotels.map(hotel => mapBackendHotel(hotel, [], ratings.get(hotel.id), roomSummaries.get(hotel.id)))
}

async function publicCatalog() {
  const [hotelPage, roomPage, placePage] = await Promise.all([
    request<Page<BackendHotel>>({ method: 'GET', url: '/hotels', params: { page: 1, limit: 100 } }),
    request<Page<BackendRoom>>({ method: 'GET', url: '/rooms', params: { page: 1, limit: 100 } }),
    request<Page<BackendPlace>>({ method: 'GET', url: '/places', params: { page: 1, limit: 100, sortBy: 'name', sortOrder: 'ASC' } }),
  ])
  const hotelPages = [hotelPage]
  const hotelPageCount = Math.ceil(hotelPage.meta.total / hotelPage.meta.limit)
  if (hotelPageCount > 1) {
    const additionalHotelPages = await Promise.all(
      Array.from({ length: hotelPageCount - 1 }, (_, index) =>
        request<Page<BackendHotel>>({
          method: 'GET',
          url: '/hotels',
          params: { page: index + 2, limit: hotelPage.meta.limit },
        }),
      ),
    )
    hotelPages.push(...additionalHotelPages)
  }
  const allHotelRecords = hotelPages.flatMap(page => page.data)
  const roomPages = [roomPage]
  const roomPageCount = Math.ceil(roomPage.meta.total / roomPage.meta.limit)
  if (roomPageCount > 1) {
    const additionalRoomPages = await Promise.all(
      Array.from({ length: roomPageCount - 1 }, (_, index) =>
        request<Page<BackendRoom>>({
          method: 'GET',
          url: '/rooms',
          params: { page: index + 2, limit: roomPage.meta.limit },
        }),
      ),
    )
    roomPages.push(...additionalRoomPages)
  }
  const allRoomRecords = roomPages.flatMap(page => page.data)
  const placePages = [placePage]
  const placePageCount = Math.ceil(placePage.meta.total / placePage.meta.limit)
  if (placePageCount > 1) {
    placePages.push(...await Promise.all(
      Array.from({ length: placePageCount - 1 }, (_, index) =>
        request<Page<BackendPlace>>({
          method: 'GET', url: '/places',
          params: { page: index + 2, limit: placePage.meta.limit, sortBy: 'name', sortOrder: 'ASC' },
        }),
      ),
    ))
  }
  const allPlaceRecords = placePages.flatMap(page => page.data)
  const destinations: Destination[] = allPlaceRecords.map(mapBackendPlace)
  const rooms: RoomType[] = allRoomRecords.map(mapBackendRoom)
  const ratingPages = await Promise.all(
    Array.from({ length: Math.ceil(allHotelRecords.length / 100) }, (_, index) =>
      request<ReviewSummary[]>({
        method: 'GET', url: '/reviews/summaries',
        params: { hotelIds: allHotelRecords.slice(index * 100, (index + 1) * 100).map(hotel => hotel.id).join(',') },
      }),
    ),
  )
  const ratings = new Map(ratingPages.flat().map(summary => [summary.hotelId, summary]))
  const hotels: Hotel[] = allHotelRecords.map(hotel =>
    mapBackendHotel(hotel, rooms.filter(room => room.hotelId === hotel.id), ratings.get(hotel.id)),
  )
  return {
    destinations, hotels, rooms, inventory: [], availability: [],
    restaurants: [], reviews: [], categories: [], services: [],
  }
}

type PartnerHotelsApi = {
  myHotels: (query: PartnerHotelQuery) => Promise<PartnerHotelPage>
  searchHotelLocations: (query: string, signal: AbortSignal) => Promise<HotelLocationResult[]>
  myHotel: (hotelId: string) => Promise<PartnerHotel>
  createHotel: (input: PartnerHotelInput) => Promise<PartnerHotel>
  updateHotel: (hotelId: string, input: Partial<PartnerHotelInput>) => Promise<PartnerHotel>
  uploadHotelDocument: (hotelId: string, input: HotelDocumentUploadInput, files: File[], documentId?: string) => Promise<PartnerHotel['documents'][number]>
  addHotelDocument: (hotelId: string, input: PartnerHotelDocumentInput) => Promise<PartnerHotel['documents'][number]>
  deleteHotelDocument: (hotelId: string, documentId: string) => Promise<void>
  uploadHotelImage: (hotelId: string, file: File) => Promise<PartnerHotel['images'][number]>
  deleteHotelImage: (hotelId: string, imageId: string) => Promise<void>
  primaryHotelImage: (hotelId: string, imageId: string) => Promise<PartnerHotel['images'][number]>
  roomImages: (roomId: string, managed?: boolean) => Promise<RoomImage[]>
  uploadRoomImage: (roomId: string, file: File) => Promise<RoomImage>
  uploadRoomImages: (roomId: string, files: readonly File[], key: string, primaryIndex?: number) => Promise<RoomImage[]>
  deleteRoomImage: (roomId: string, imageId: string) => Promise<void>
  primaryRoomImage: (roomId: string, imageId: string) => Promise<RoomImage>
  submitHotel: (hotelId: string) => Promise<PartnerHotel>
}

export type FavoriteTargetType = 'PLACE' | 'HOTEL'
export type ApiFavorite = { targetType: FavoriteTargetType; targetId: string; createdAt: string }

type AdminHotelsApi = {
  adminHotels: (query: PartnerHotelQuery) => Promise<PartnerHotelPage>
  adminHotel: (hotelId: string) => Promise<PartnerHotel>
  adminHotelReviewHistory: (hotelId: string) => Promise<AdminHotelReviewHistory[]>
  reviewHotel: (hotelId: string, action: AdminHotelReviewCommand, reason?: string) => Promise<PartnerHotel>
}

type PartnerRoomsApi = {
  amenities: (page?: number, limit?: number) => Promise<Page<AmenityOption>>
  roomGuestPolicies: (hotelId: string | string[]) => Promise<RoomGuestPolicy[]>
  saveRoomGuestPolicy: (input: RoomGuestPolicyInput) => Promise<RoomGuestPolicy>
  managedRooms: (hotelId: string) => Promise<ManagedRoomPage>
  managedRoomPage: (query: { page: number; limit: number; hotelId?: string; roomType?: string; search?: string }) => Promise<ManagedRoomPage>
  managedRoom: (roomId: string) => Promise<ManagedRoom>
  createManagedRoom: (input: ManagedRoomInput) => Promise<ManagedRoom>
  createManagedRoomBatch: (input: CreateManagedRoomBatchInput) => Promise<ManagedRoom[]>
  copyManagedRooms: (roomId: string, input: Pick<ManagedRoomInput, 'hotelId' | 'roomType' | 'operationalStatus'> & { roomNumbers: string[] }) => Promise<ManagedRoom[]>
  updateManagedRoom: (roomId: string, input: Partial<ManagedRoomInput>) => Promise<ManagedRoom>
  deleteManagedRoom: (roomId: string) => Promise<void>
}

type HotelOwnersApi = {
  hotelOwners: (page: number, limit: number, search?: string) => Promise<HotelOwnerPage>
  hotelOwnerProfile: (userId: string) => Promise<HotelOwnerProfile>
  hotelOwnerBanks: () => Promise<BankOption[]>
  createHotelOwnerProfile: (profile: HotelOwnerProfile) => Promise<HotelOwnerProfile>
  updateHotelOwnerProfile: (userId: string, profile: Partial<HotelOwnerProfile>) => Promise<HotelOwnerProfile>
  deleteHotelOwnerProfile: (userId: string) => Promise<void>
  createAmenity: (input: Pick<AmenityOption, 'code' | 'name'>) => Promise<AmenityOption>
  updateAmenity: (id: string, input: Partial<Pick<AmenityOption, 'code' | 'name'>>) => Promise<AmenityOption>
  deleteAmenity: (id: string) => Promise<void>
  hotelAmenities: (hotelId: string, page?: number, limit?: number) => Promise<Page<AmenityOption>>
  createHotelAmenity: (hotelId: string, input: Pick<AmenityOption, 'code' | 'name'>) => Promise<AmenityOption>
  updateHotelAmenity: (hotelId: string, id: string, input: Partial<Pick<AmenityOption, 'code' | 'name'>>) => Promise<AmenityOption>
  deleteHotelAmenity: (hotelId: string, id: string) => Promise<void>
}

type PlaceManagementApi = {
  adminPlaces: (query?: { page?: number; limit?: number; search?: string; status?: 'ACTIVE' | 'INACTIVE' }) => Promise<Page<PlaceAdminListItem>>
  adminPlace: (placeId: string) => Promise<AdminPlace>
  placeCatalogOptions: () => Promise<PlaceCatalogOptions>
  createPlace: (input: PlaceAdminRequest, image?: File) => Promise<AdminPlace>
  updatePlace: (placeId: string, input: PlaceAdminRequest, image?: File) => Promise<AdminPlace>
  deletePlace: (placeId: string) => Promise<void>
}

type CancellationPoliciesApi = {
  cancellationPolicies: (hotelId: string, page?: number) => Promise<Page<CancellationPolicy>>
  cancellationPolicySchedule: (hotelId: string) => Promise<CancellationPolicySchedule>
  createCancellationPolicy: (input: CancellationPolicyInput) => Promise<CancellationPolicy>
  updateCancellationPolicy: (id: string, input: Partial<CancellationPolicyInput>) => Promise<CancellationPolicy>
  deleteCancellationPolicy: (id: string) => Promise<void>
}

type BookingsManagementApi = {
  platformSettings: () => Promise<PlatformSettingSection[]>
  savePlatformSettings: (section: string, revision: number, values: Record<string, PlatformSettingValue>) => Promise<PlatformSettingSection>
  publicMapSettings: () => Promise<{ mapboxToken: string | null }>
  bookingSettings: () => Promise<BookingSettings>
  saveBookingSettings: (commissionRate: number) => Promise<BookingSettings>
  automaticSettlementSchedule: () => Promise<AutomaticSettlementSchedule>
  saveAutomaticSettlementSchedule: (input: AutomaticSettlementScheduleInput) => Promise<AutomaticSettlementSchedule>
  previewAutomaticSettlementSchedule: (input: AutomaticSettlementCadence) => Promise<AutomaticSettlementPreview>
  managedBookings: (query: BookingListQuery) => Promise<Page<ManagedBooking>>
  managedBooking: (bookingId: string) => Promise<ManagedBooking>
  completeManagedBooking: (bookingId: string) => Promise<ManagedBooking>
  refundManagedBooking: (bookingId: string, refundAmount: number, refundReason: string) => Promise<ManagedBooking>
  confirmManagedManualRefund: (bookingId: string, refundAmount: number, refundTransactionId: string) => Promise<ManagedBooking>
}

type SettlementsApi = {
  settlementBatches: (filters?: { hotelId?: string; status?: SettlementStatus }) => Promise<SettlementBatch[]>
  partnerSettlementBatches: () => Promise<SettlementBatch[]>
  requestSettlementPayout: (id: string, revision: number) => Promise<SettlementBatch>
  settlementBatch: (id: string) => Promise<SettlementBatch>
  createSettlementBatch: (input: { hotelId: string; periodStart: string; periodEnd: string }) => Promise<SettlementBatch>
  previewSettlementBatches: (input: SettlementPreviewInput) => Promise<SettlementPreviewRow[]>
  settlementPreviewDetails: (hotelId: string, input: SettlementPreviewDetailsInput) => Promise<SettlementPreviewItem[]>
  createSettlementBatches: (input: SettlementBulkInput) => Promise<SettlementCreationResult[]>
  approveSettlementBatch: (id: string) => Promise<SettlementBatch>
  startSettlementBatch: (id: string) => Promise<SettlementBatch>
  confirmSettlementBatch: (id: string, transferReference: string) => Promise<SettlementBatch>
  failSettlementBatch: (id: string, reason: string) => Promise<SettlementBatch>
}

type ReviewsApi = {
  reviewPage: (query: ReviewManagementQuery) => Promise<Page<Review>>
  managedReview: (reviewId: string) => Promise<Review>
  publicReviewPage: (query: ReviewManagementQuery) => Promise<Page<Review>>
  publicReviewSummary: (hotelId: string) => Promise<ReviewSummary>
  reviewSummary: (hotelId: string) => Promise<ReviewSummary>
  myBookingReview: (bookingId: string) => Promise<Review | null>
  reviewHistory: (reviewId: string) => Promise<ReviewModerationHistory[]>
  createBookingReview: (bookingId: string, stars: number, content: string) => Promise<Review>
  moderateManagedReview: (reviewId: string, action: ReviewModerationAction, reason?: string, note?: string) => Promise<Review>
}

type ReportsApi = {
  reportSummary: (query: ReportQuery) => Promise<ReportSummary>
  reportTimeseries: (query: ReportQuery) => Promise<ReportTimeseries>
}

const toDateTimeInput = (value: string) => {
  const localDate = new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60_000)
  return localDate.toISOString().slice(0, 16)
}
const toBackendTime = (value: string) => new Date(value).toISOString()

async function loadMyItineraries(userId: string) {
  const itineraries = await fetchAllPages(page => request<Page<BackendItinerary>>({
    method: 'GET', url: '/itineraries',
    params: { page, limit: 100, sortBy: 'updatedAt', sortOrder: 'DESC' },
  }))
  const stopPages = await Promise.all(itineraries.map(itinerary => fetchAllPages(page => request<Page<BackendStopover>>({
    method: 'GET', url: '/itineraries/' + itinerary.id + '/stopovers',
    params: { page, limit: 100, sortBy: 'stopOrder', sortOrder: 'ASC' },
  }))))
  const backendStops = stopPages.flat()
  const placeIds = [...new Set(backendStops.flatMap(stop => stop.placeId ? [stop.placeId] : []))]
  const places = await Promise.all(placeIds.map(id => request<BackendPlace>({ method: 'GET', url: '/places/' + id })))
  const placeById = new Map(places.map(place => [place.id, place]))
  const activityPages = await Promise.all(backendStops.map(stop => fetchAllPages(page => request<Page<BackendActivity>>({
    method: 'GET', url: '/stopovers/' + stop.id + '/activities',
    params: { page, limit: 100, sortBy: 'activityOrder', sortOrder: 'ASC' },
  }))))
  const trips: Itinerary[] = itineraries.map(itinerary => ({
    id: itinerary.id,
    userId: itinerary.touristUserId || userId,
    name: itinerary.name,
    city: itinerary.destinationCity,
    startDate: itinerary.startDate,
    endDate: itinerary.endDate,
    adults: itinerary.adultCount,
    children: itinerary.childCount,
    budget: itinerary.budget ?? 0,
    note: itinerary.description ?? '',
    source: itinerary.isAiGenerated ? 'demo-planner' : 'manual',
    status: itinerary.status,
    updatedAt: itinerary.updatedAt,
    routingSummary: itinerary.routingSummary ?? null,
  }))
  const stops: Stopover[] = backendStops.map(stop => {
    const place = placeById.get(stop.placeId ?? '')
    return {
      id: stop.id,
      tripId: stop.itineraryId,
      placeId: stop.placeId ?? undefined,
      name: stop.customName ?? place?.name ?? 'Địa điểm đã lưu',
      address: stop.customAddress ?? place?.address ?? place?.city ?? '',
      lat: stop.latitude ?? place?.latitude ?? undefined,
      lng: stop.longitude ?? place?.longitude ?? undefined,
      start: toDateTimeInput(stop.arrivalTime),
      end: toDateTimeInput(stop.departureTime),
      order: stop.stopOrder,
      note: stop.description ?? '',
    }
  })
  const activities: TravelActivity[] = activityPages.flat().map(activity => ({
    id: activity.id,
    stopId: activity.stopoverId,
    name: activity.name,
    order: activity.activityOrder,
    start: toDateTimeInput(activity.startTime),
    end: toDateTimeInput(activity.endTime),
    note: activity.description ?? '',
    cost: activity.estimatedCost ?? 0,
  }))
  return { trips, stops, activities }
}

type CoreApi = {
  publicData: () => Promise<{
    destinations: Destination[]
    hotels: Hotel[]
    rooms: RoomType[]
    inventory: Array<{ roomId: string; date: string; offered: number; price: number; revision: number }>
    availability: Array<{ roomId: string; date: string; offered: number; price: number; revision: number; sold: number; held: number; available: number }>
    restaurants: unknown[]
    reviews: Review[]
    categories: unknown[]
    services: unknown[]
  }>
  currentUser: () => Promise<User | null>
  login: (username: string, password: string) => Promise<User | TwoFactorRequired>
  logout: () => Promise<void>
  register: (name: string, username: string, email: string, password: string) => Promise<unknown>
  registerHotelOwner: (name: string, username: string, email: string, password: string) => Promise<unknown>
  verifyOtp: (email: string, otp: string) => Promise<User>
  requestOtp: (email: string) => Promise<unknown>
  resendOtp: (email: string) => Promise<unknown>
  resetPassword: (email: string, password: string, otp: string) => Promise<unknown>
  verifyTwoFactor: (code: string) => Promise<TwoFactorVerification>
  setupTwoFactor: () => Promise<TwoFactorSetup>
  confirmTwoFactor: (code: string) => Promise<TwoFactorRecoveryCodes>
  regenerateTwoFactorRecoveryCodes: (code: string) => Promise<TwoFactorRecoveryCodes>
  disableTwoFactor: (code: string) => Promise<void>
  myProfile: () => Promise<User>
  saveProfile: (userId: string, values: UserProfileInput) => Promise<User>
  requestDeletion: (userId: string, password: string) => Promise<unknown>
  myPreference: () => Promise<TravelPreference | null>
  preferenceOptions: () => Promise<PreferenceOptions>
  savePreference: (userId: string, pref: TravelPreferenceInput) => Promise<TravelPreference>
  clearPreference: (userId: string) => Promise<void>
  myFavorites: () => Promise<ApiFavorite[]>
  toggleFavorite: (userId: string, id: string) => Promise<string[]>
  toggleMyFavorite: (targetType: FavoriteTargetType, targetId: string) => Promise<{ saved: boolean }>
  myItineraries: (userId: string) => Promise<{ trips: Itinerary[]; stops: Stopover[]; activities: TravelActivity[] }>
  recommend: (query: string, options?: { userId?: string; usePreferences?: boolean }) => Promise<unknown>
  chat: (input: TravelChatInput) => Promise<TravelChatResponse>
  exploreChat: (input: {
    message: string
    mode?: 'search' | 'recommendation'
    city?: string
    categoryCode?: string
    conversationId?: string
    preferences?: string[]
  }) => Promise<TravelChatResponse>
  exploreRecommendations: (input?: { query?: string; city?: string; categoryCode?: string; preferences?: string[]; excludePlaceIds?: string[] }, signal?: AbortSignal) => Promise<{ items: TravelRecommendation[]; personalized: boolean; source?: 'ai' | 'rating_fallback' }>
  recordRecommendationInteraction: (placeId: string, action: 'view' | 'favorite') => Promise<{ recorded: boolean }>
  calculateItineraryRoute: (input: RoutePreviewRequest) => Promise<ItineraryRoutingSummary>
  plan: (input: PlannerInput) => Promise<PlannerResult>
  saveItineraryPlan: (userId: string, input: SaveItineraryPlanInput) => Promise<Itinerary>
  savePlannedTrip: (userId: string, result: PlannerResult) => Promise<Itinerary>
  saveTrip: (userId: string, values: Itinerary) => Promise<Itinerary>
  deleteTrip: (userId: string, tripId: string) => Promise<void>
  saveStop: (userId: string, stop: Stopover) => Promise<void>
  deleteStop: (userId: string, stopId: string, tripId?: string) => Promise<void>
  saveActivity: (userId: string, activity: TravelActivity) => Promise<void>
  deleteActivity: (userId: string, activityId: string, stopId?: string) => Promise<void>
  searchRoomAvailability: (query: { hotelId?: string; checkInDate: string; checkOutDate: string }) => Promise<{ hotelId: string | null; checkInDate: string; checkOutDate: string; availableRoomIds: string[] }>
  touristBookings: () => Promise<{ bookings: Booking[]; payments: Payment[]; refunds: Refund[] }>
  touristBookingsPage: (query: TouristBookingQuery, signal?: AbortSignal) => Promise<DataPage<Booking>>
  touristBooking: (bookingId: string) => Promise<{ booking: Booking; payment: Payment; refund: Refund | null; reviewed: false }>
  createBooking: (userId: string, values: BookingInput) => Promise<Booking>
  refreshPayosPayment: (bookingId: string) => Promise<ManagedBooking>
  refreshPayosRefund: (bookingId: string) => Promise<ManagedBooking>
  createPayosPayment: (bookingId: string) => Promise<{ bookingId: string; paymentUrl: string; expiresAt: string }>
  payBooking: (userId: string, bookingId: string, outcome?: 'success' | 'failure' | 'expire') => Promise<Booking>
  previewBookingCancellation: (userId: string, bookingId: string) => Promise<CancellationPreview>
  cancelBooking: (userId: string, bookingId: string, previewVersion?: string) => Promise<Booking>
  addReview: (userId: string, bookingId: string, stars: number, content: string) => Promise<unknown>
  publicHotel: (hotelId: string, signal?: AbortSignal) => Promise<Hotel>
  publicHotelRooms: (hotelId: string, signal?: AbortSignal) => Promise<RoomType[]>
  publicHotelsPage: (query: {
    page: number
    limit: number
    search?: string
    ids?: string[]
    view?: 'full' | 'options'
    sortBy?: 'createdAt' | 'name'
    sortOrder?: 'ASC' | 'DESC'
  }, signal?: AbortSignal) => Promise<DataPage<Hotel>>
  publicHotelsByIds: (ids: string[], signal?: AbortSignal) => Promise<Hotel[]>
  publicHotelsCatalog: (signal?: AbortSignal) => Promise<Hotel[]>
  publicRoomsCatalog: (signal?: AbortSignal) => Promise<RoomType[]>
  publicPlacesByIds: (ids: string[], signal?: AbortSignal) => Promise<Destination[]>
  notifications: (page?: number, limit?: number) => Promise<Page<Notification> & { meta: Page<Notification>['meta'] & { unreadCount: number } }>
  markNotificationRead: (notificationId: string) => Promise<Notification>
  markAllNotificationsRead: () => Promise<{ updated: number }>
  adminUsers: (query: AdminUserQuery) => Promise<AdminUserPage>
  adminUser: (userId: string) => Promise<AdminUser>
  createAdminUser: (input: CreateAdminUserInput) => Promise<AdminUser>
  updateAdminUser: (userId: string, input: UpdateAdminUserInput) => Promise<AdminUser>
  resetAdminUserPassword: (userId: string, newPassword: string) => Promise<void>
  deleteAdminUser: (userId: string) => Promise<void>
}

export const api: CoreApi & PartnerHotelsApi & AdminHotelsApi & PartnerRoomsApi & HotelOwnersApi & PlaceManagementApi & CancellationPoliciesApi & BookingsManagementApi & SettlementsApi & ReviewsApi & ReportsApi & PublicPlacesApi & PlaceTaxonomiesApi = {
  publicPlaces: async (query, signal) => {
    const { relevance, search, searchMode, ids, ...filters } = query
    const keyword = search?.trim()
    const useSemantic = searchMode === 'semantic' && Boolean(keyword)
    const page = useSemantic
      ? await request<PublicPlacePage<BackendPlace>>({
          method: 'POST',
          url: '/ai/places/search',
          data: { ...filters, search: keyword, relevance: Boolean(relevance ?? true) },
          timeout: aiRequestTimeoutMs,
          signal,
        })
      : await request<PublicPlacePage<BackendPlace>>({
          method: 'GET',
          url: '/places',
          params: {
            ...filters,
            ...(ids?.length ? { ids: ids.join(',') } : {}),
            ...(keyword ? { search: keyword } : {}),
            status: 'ACTIVE',
          },
          signal,
        })
    return {
      ...page,
      searchMode: page.searchMode ?? (useSemantic ? 'semantic' : 'keyword'),
      data: page.data.map(mapBackendPlace),
    }
  },
  publicPlacesByIds: async (ids, signal) => {
    const unique = [...new Set(ids)]
    if (!unique.length) return []
    const pages = await Promise.all(
      chunkIds(unique).map(batch =>
        request<PublicPlacePage<BackendPlace>>({
          method: 'GET',
          url: '/places',
          params: { page: 1, limit: 100, status: 'ACTIVE', ids: batch.join(',') },
          signal,
        }),
      ),
    )
    const byId = new Map(pages.flatMap(page => page.data).map(place => [place.id, mapBackendPlace(place)]))
    return unique.map(id => byId.get(id)).filter((place): place is Destination => Boolean(place))
  },
  publicPlace: (placeId, signal) => request<BackendPlace>({ method: 'GET', url: '/places/' + placeId, signal }).then(mapBackendPlace),
  similarPlaces: async (placeId, limit = 4, signal) => {
    const response = await request<{ data: BackendPlace[] }>({
      method: 'GET',
      url: '/places/' + encodeURIComponent(placeId) + '/similar',
      params: { limit },
      signal,
    })
    return response.data.map(mapBackendPlace)
  },
  placeReviews: async (placeId, query, signal) => {
    const response = await request<BackendPlaceReviewsPage>({
      method: 'GET',
      url: '/places/' + encodeURIComponent(placeId) + '/reviews',
      params: {
        page: query?.page ?? 1,
        limit: query?.limit ?? 10,
        ...(query?.rating ? { rating: query.rating } : {}),
      },
      signal,
    })
    return {
      total: response.meta.total,
      items: response.data.map(review => ({
        id: review.id,
        placeId: review.placeId,
        userId: review.userId,
        authorName: review.authorName,
        isAnonymous: review.isAnonymous,
        rating: review.rating,
        text: review.content,
        occurredAt: review.occurredAt,
      })),
      meta: response.meta,
      summary: response.summary,
    }
  },
  publicPlaceOptions: async signal => {
    const options = await request<PlaceCatalogOptions>({ method: 'GET', url: '/places/options', signal })
    return {
      cities: options.cities,
      cityCounts: options.cityCounts ?? {},
      categories: options.categories,
      topics: options.topics ?? [],
    }
  },
  mapPlaces: async (query, signal) => {
    const page = await request<BackendMapPlacePage>({
      method: 'GET',
      url: '/places/map',
      params: {
        bbox: query.bbox.join(','),
        zoom: query.zoom,
        categoryCodes: [...query.categoryCodes].sort().join(',') || undefined,
        view: query.view,
      },
      signal,
    })
    return {
      ...page,
      data: page.data.map(place => ({
        id: place.id,
        source: 'BACKEND' as const,
        name: place.name,
        categoryCode: place.categoryCode,
        categoryName: place.categoryName,
        lat: place.latitude,
        lng: place.longitude,
        ...(place.address !== undefined ? { address: place.address } : {}),
        ...(place.city !== undefined ? { city: place.city } : {}),
        ...(place.description !== undefined ? { description: place.description } : {}),
        ...(place.averageRating !== undefined ? { rating: place.averageRating } : {}),
        ...(place.reviewCount !== undefined ? { reviewCount: place.reviewCount } : {}),
        ...(place.estimatedVisitDurationMinutes !== undefined ? { estimatedVisitDurationMinutes: place.estimatedVisitDurationMinutes } : {}),
        ...(place.primaryImageUrl !== undefined ? { image: place.primaryImageUrl ? apiAssetUrl(place.primaryImageUrl) : null } : {}),
        ...(place.openingHours?.display ? { openingHours: place.openingHours.display } : {}),
        ...(place.price ? { price: place.price.isFree ? 0 : place.price.minPrice } : {}),
      })),
    }
  },
  placeCategories: () => request<PlaceTaxonomy[]>({ method: 'GET', url: '/place-categories' }),
  createPlaceCategory: input => request<PlaceTaxonomy>({ method: 'POST', url: '/place-categories', data: input }),
  updatePlaceCategory: (id, input) => request<PlaceTaxonomy>({ method: 'PATCH', url: '/place-categories/' + id, data: input }),
  deletePlaceCategory: id => request<void>({ method: 'DELETE', url: '/place-categories/' + id }),
  placeTopics: () => request<PlaceTaxonomy[]>({ method: 'GET', url: '/topics' }),
  createPlaceTopic: input => request<PlaceTaxonomy>({ method: 'POST', url: '/topics', data: input }),
  updatePlaceTopic: (id, input) => request<PlaceTaxonomy>({ method: 'PATCH', url: '/topics/' + id, data: input }),
  deletePlaceTopic: id => request<void>({ method: 'DELETE', url: '/topics/' + id }),
  verifyTwoFactor: (code: string) => request<BackendUser & { returnTo: string }>({ method: 'POST', url: '/auth/2fa/verify', data: { code } }).then(result => ({ user: mapBackendUser(result), returnTo: result.returnTo } satisfies TwoFactorVerification)),
  setupTwoFactor: () => request<TwoFactorSetup>({ method: 'POST', url: '/auth/2fa/setup' }),
  confirmTwoFactor: (code: string) => request<TwoFactorRecoveryCodes>({ method: 'POST', url: '/auth/2fa/confirm', data: { code } }),
  regenerateTwoFactorRecoveryCodes: (code: string) => request<TwoFactorRecoveryCodes>({ method: 'POST', url: '/auth/2fa/recovery-codes', data: { code } }),
  disableTwoFactor: (code: string) => request<void>({ method: 'POST', url: '/auth/2fa/disable', data: { code } }),
  preferenceOptions: () => request<PreferenceOptions>({ method: 'GET', url: '/users/me/preference-options' }),
  publicData: publicCatalog,
  myItineraries: loadMyItineraries,
  adminPlaces: query => request<Page<PlaceAdminListItem>>({ method: 'GET', url: '/places', params: { page: 1, limit: 100, sortBy: 'name', sortOrder: 'ASC', ...query } }),
  adminPlace: placeId => request<AdminPlace>({ method: 'GET', url: '/places/' + placeId }),
  placeCatalogOptions: () => request<PlaceCatalogOptions>({ method: 'GET', url: '/places/options' }),
  createPlace: (input, image) => writePlace('POST', '/places', input, image),
  updatePlace: (placeId, input, image) => writePlace('PATCH', '/places/' + placeId, input, image),
  deletePlace: placeId => request<void>({ method: 'DELETE', url: '/places/' + placeId }),
  adminUsers: (query: AdminUserQuery) => request<AdminUserPage>({ method: 'GET', url: '/users', params: query }),
  adminUser: (userId: string) => request<AdminUser>({ method: 'GET', url: '/users/' + userId }),
  createAdminUser: (input: CreateAdminUserInput) => request<AdminUser>({ method: 'POST', url: '/users', data: input }),
  updateAdminUser: (userId: string, input: UpdateAdminUserInput) => request<AdminUser>({ method: 'PATCH', url: '/users/' + userId, data: input }),
  resetAdminUserPassword: (userId: string, newPassword: string) => request<void>({ method: 'PUT', url: '/users/' + userId + '/password', data: { newPassword } }),
  deleteAdminUser: (userId: string) => request<void>({ method: 'DELETE', url: '/users/' + userId }),
  myHotels: (query: PartnerHotelQuery) => request<PartnerHotelPage>({ method: 'GET', url: '/hotels/mine', params: query }),
  searchHotelLocations: (query, signal) => request<HotelLocationResult[]>({ method: 'GET', url: '/hotels/location-search', params: { q: query }, signal }),
  myHotel: (hotelId: string) => request<PartnerHotel>({ method: 'GET', url: '/hotels/mine/' + hotelId }),
  createHotel: (input: PartnerHotelInput) => request<PartnerHotel>({ method: 'POST', url: '/hotels', data: input }),
  updateHotel: (hotelId: string, input: Partial<PartnerHotelInput>) => request<PartnerHotel>({ method: 'PATCH', url: '/hotels/' + hotelId, data: input }),
  uploadHotelDocument: (hotelId, input, files, documentId) => {
    const data = new FormData()
    data.append('documentType', input.documentType)
    data.append('documentNumber', input.documentNumber)
    if (input.issuedAt) data.append('issuedAt', input.issuedAt)
    if (input.expiresAt) data.append('expiresAt', input.expiresAt)
    files.forEach(file => data.append('files', file))
    return request<PartnerHotel['documents'][number]>({ method: documentId ? 'PATCH' : 'POST', url: '/hotels/' + hotelId + '/documents/' + (documentId ? documentId + '/upload' : 'upload'), data, headers: { 'Content-Type': undefined }, timeout: 60000 })
  },
  addHotelDocument: (hotelId: string, input: PartnerHotelDocumentInput) => request<PartnerHotel['documents'][number]>({ method: 'POST', url: '/hotels/' + hotelId + '/documents', data: input }),
  deleteHotelDocument: (hotelId: string, documentId: string) => request<void>({ method: 'DELETE', url: '/hotels/' + hotelId + '/documents/' + documentId }),
  uploadHotelImage: (hotelId, file) => {
    const data = new FormData()
    data.append('file', file)
    return request<PartnerHotel['images'][number]>({ method: 'POST', url: '/hotels/' + hotelId + '/images', data, headers: { 'Content-Type': undefined }, timeout: 60000 })
  },
  deleteHotelImage: (hotelId, imageId) => request<void>({ method: 'DELETE', url: '/hotels/' + hotelId + '/images/' + imageId }),
  primaryHotelImage: (hotelId, imageId) => request({ method: 'PATCH', url: '/hotels/' + hotelId + '/images/' + imageId + '/primary' }),
  roomImages: (roomId, managed = false) => request({ method: 'GET', url: '/rooms/' + (managed ? 'mine/' : '') + roomId + '/images' }),
  uploadRoomImage: (roomId, file) => {
    const data = new FormData(); data.append('file', file)
    return request({ method: 'POST', url: '/rooms/' + roomId + '/images', data, headers: { 'Content-Type': undefined }, timeout: 60000 })
  },
  uploadRoomImages: (roomId, files, key, primaryIndex) => {
    const data = new FormData()
    for (const file of files) data.append('files', file)
    if (primaryIndex !== undefined) data.append('primaryIndex', String(primaryIndex))
    return request({
      method: 'POST', url: '/rooms/' + roomId + '/images/batch', data,
      headers: { 'Content-Type': undefined, 'Idempotency-Key': key },
      timeout: 120000,
    })
  },
  deleteRoomImage: (roomId, imageId) => request({ method: 'DELETE', url: '/rooms/' + roomId + '/images/' + imageId }),
  primaryRoomImage: (roomId, imageId) => request({ method: 'PATCH', url: '/rooms/' + roomId + '/images/' + imageId + '/primary' }),
  submitHotel: (hotelId: string) => request<PartnerHotel>({ method: 'PUT', url: '/hotels/' + hotelId + '/submit' }),
  adminHotels: (query: PartnerHotelQuery) => request<PartnerHotelPage>({ method: 'GET', url: '/admin/hotels', params: query }),
  adminHotel: (hotelId: string) => request<PartnerHotel>({ method: 'GET', url: '/admin/hotels/' + hotelId }),
  adminHotelReviewHistory: (hotelId: string) => request<AdminHotelReviewHistory[]>({ method: 'GET', url: '/admin/hotels/' + hotelId + '/review-history' }),
  reviewHotel: (hotelId: string, action: AdminHotelReviewCommand, reason?: string) => request<PartnerHotel>({ method: 'PATCH', url: '/admin/hotels/' + hotelId + '/status', data: { action, ...(reason ? { reason } : {}) } }),
  amenities: (page?: number, limit = 100) => request<Page<AmenityOption>>({ method: 'GET', url: '/amenities', params: { page, limit, sortBy: 'name', sortOrder: 'ASC' } }),
  roomGuestPolicies: hotelId => request<RoomGuestPolicy[]>({ method: 'GET', url: '/rooms/guest-policies', params: Array.isArray(hotelId) ? { hotelIds: hotelId.join(',') } : { hotelId } }),
  saveRoomGuestPolicy: input => request<RoomGuestPolicy>({ method: 'PUT', url: '/rooms/guest-policies', data: input }),
  managedRoomPage: query => request<ManagedRoomPage>({ method: 'GET', url: '/rooms/mine', params: { ...query, sortBy: 'roomNumber', sortOrder: 'ASC' } }),
  managedRooms: hotelId => request<ManagedRoomPage>({ method: 'GET', url: '/rooms', params: { page: 1, limit: 100, hotelId, sortBy: 'roomNumber', sortOrder: 'ASC' } }),
  managedRoom: roomId => request<ManagedRoom>({ method: 'GET', url: '/rooms/' + roomId }),
  createManagedRoom: input => request<ManagedRoom>({ method: 'POST', url: '/rooms', data: input }),
  createManagedRoomBatch: input => request<ManagedRoom[]>({ method: 'POST', url: '/rooms/batches', data: input }),
  copyManagedRooms: (roomId, input) => request<ManagedRoom[]>({
    method: 'POST', url: `/rooms/${roomId}/copies`, data: input,
  }),
  updateManagedRoom: (roomId, input) => request<ManagedRoom>({ method: 'PATCH', url: '/rooms/' + roomId, data: input }),
  deleteManagedRoom: roomId => request<void>({ method: 'DELETE', url: '/rooms/' + roomId }),
  hotelOwners: (page, limit, search) => request<HotelOwnerPage>({ method: 'GET', url: '/hotel-owners', params: { page, limit, ...(search ? { search } : {}), sortBy: 'userId', sortOrder: 'ASC' } }),
  hotelOwnerProfile: userId => request<HotelOwnerProfile>({ method: 'GET', url: '/hotel-owners/' + userId }),
  hotelOwnerBanks: () => request<BankOption[]>({ method: 'GET', url: '/hotel-owners/banks' }),
  createHotelOwnerProfile: input => request<HotelOwnerProfile>({ method: 'POST', url: '/hotel-owners', data: input }),
  updateHotelOwnerProfile: (userId, input) => request<HotelOwnerProfile>({ method: 'PATCH', url: '/hotel-owners/' + userId, data: input }),
  deleteHotelOwnerProfile: userId => request<void>({ method: 'DELETE', url: '/hotel-owners/' + userId }),
  createAmenity: input => request<AmenityOption>({ method: 'POST', url: '/amenities', data: input }),
  updateAmenity: (id, input) => request<AmenityOption>({ method: 'PATCH', url: '/amenities/' + id, data: input }),
  deleteAmenity: id => request<void>({ method: 'DELETE', url: '/amenities/' + id }),
  hotelAmenities: (hotelId, page = 1, limit = 100) => request<Page<AmenityOption>>({ method: 'GET', url: '/hotels/' + hotelId + '/amenities', params: { page, limit, sortBy: 'name', sortOrder: 'ASC' } }),
  createHotelAmenity: (hotelId, input) => request<AmenityOption>({ method: 'POST', url: '/hotels/' + hotelId + '/amenities', data: input }),
  updateHotelAmenity: (hotelId, id, input) => request<AmenityOption>({ method: 'PATCH', url: '/hotels/' + hotelId + '/amenities/' + id, data: input }),
  deleteHotelAmenity: (hotelId, id) => request<void>({ method: 'DELETE', url: '/hotels/' + hotelId + '/amenities/' + id }),
  cancellationPolicies: (hotelId, page = 1) => request<Page<CancellationPolicy>>({ method: 'GET', url: '/cancellation-policies', params: { page, limit: 100, hotelId, sortBy: 'name', sortOrder: 'ASC' } }),
  cancellationPolicySchedule: hotelId => request<CancellationPolicySchedule>({ method: 'GET', url: '/cancellation-policies/schedule/' + hotelId }),
  createCancellationPolicy: input => request<CancellationPolicy>({ method: 'POST', url: '/cancellation-policies', data: input }),
  updateCancellationPolicy: (id, input) => request<CancellationPolicy>({ method: 'PATCH', url: '/cancellation-policies/' + id, data: input }),
  deleteCancellationPolicy: id => request<void>({ method: 'DELETE', url: '/cancellation-policies/' + id }),
  managedBookings: query => request<Page<ManagedBooking>>({ method: 'GET', url: '/bookings', params: query }),
  managedBooking: bookingId => request<ManagedBooking>({ method: 'GET', url: '/bookings/' + bookingId }),
  completeManagedBooking: bookingId => request<ManagedBooking>({ method: 'PUT', url: '/bookings/' + bookingId + '/complete' }),
  refundManagedBooking: (bookingId, refundAmount, refundReason) => request<ManagedBooking>({ method: 'PUT', url: '/bookings/' + bookingId + '/refund', data: { refundAmount, refundReason } }),
  confirmManagedManualRefund: (bookingId, refundAmount, refundTransactionId) => request<ManagedBooking>({ method: 'PUT', url: '/bookings/' + bookingId + '/refund/manual-completion', data: { refundAmount, refundTransactionId } }),
  reviewPage: query => request<Page<Review>>({ method: 'GET', url: '/reviews', params: query }),
  managedReview: reviewId => request<Review>({ method: 'GET', url: '/reviews/' + reviewId }),
  publicReviewPage: query => request<Page<Review>>({ method: 'GET', url: '/reviews/public', params: query }),
  publicReviewSummary: hotelId => request<ReviewSummary>({ method: 'GET', url: '/reviews/summary', params: { hotelId } }),
  reviewSummary: hotelId => request<ReviewSummary>({ method: 'GET', url: '/reviews/summary/management', params: { hotelId } }),
  myBookingReview: bookingId => request<Review | null>({ method: 'GET', url: '/bookings/' + bookingId + '/reviews/mine' }),
  reviewHistory: reviewId => request<ReviewModerationHistory[]>({ method: 'GET', url: '/reviews/' + reviewId + '/history' }),
  createBookingReview: (bookingId, stars, content) => request<Review>({ method: 'POST', url: '/bookings/' + bookingId + '/reviews', data: { stars, content } }),
  moderateManagedReview: (reviewId, action, reason, note) => request<Review>({ method: 'PATCH', url: '/reviews/' + reviewId + '/moderation', data: { action, ...(reason ? { reason } : {}), ...(note ? { note } : {}) } }),
  reportSummary: query => request<ReportSummary>({ method: 'GET', url: '/reports/summary', params: query }),
  reportTimeseries: query => request<ReportTimeseries>({ method: 'GET', url: '/reports/timeseries', params: query }),
  currentUser: () => request<BackendUser>({ method: 'GET', url: '/auth/me' }).then(mapBackendUser),
  login: (username, password) => request<BackendUser | TwoFactorRequired>({ method: 'POST', url: '/auth/login', data: { username, password } }).then(result => 'requiresTwoFactor' in result ? result : mapBackendUser(result)),
  logout: () => request<void>({ method: 'POST', url: '/auth/logout' }),
  register: (name, username, email, password) => request({ method: 'POST', url: '/auth/register', data: { displayName: name, username, email, password } }),
  registerHotelOwner: (name, username, email, password) => request({ method: 'POST', url: '/auth/hotel-owners/register', data: { displayName: name, username, email, password } }),
  verifyOtp: (email, otp) => request<BackendUser>({ method: 'POST', url: '/auth/verify-otp/session', data: { email, otp } }).then(mapBackendUser),
  requestOtp: email => request({ method: 'POST', url: '/auth/forgot-password', data: { email } }),
  resendOtp: email => request({ method: 'POST', url: '/auth/resend-otp', data: { email } }),
  resetPassword: (email, password, otp) => request({ method: 'POST', url: '/auth/reset-password', data: { email, password, otp } }),
  myProfile: () => request<BackendUser>({ method: 'GET', url: '/users/me' }).then(mapBackendUser),
  saveProfile: (_userId: string, values: UserProfileInput) => request<BackendUser>({ method: 'PATCH', url: '/users/me', data: { displayName: values.name, phoneNumber: values.phone ?? null, dateOfBirth: values.dateOfBirth ?? null, gender: values.gender ?? null } }).then(mapBackendUser),
  requestDeletion: (userId, password) => request({ method: 'POST', url: '/users/' + userId + '/deletion-request', data: { password } }),
  myPreference: () => request<TravelPreference | null>({ method: 'GET', url: '/users/me/preferences' }),
  savePreference: (_userId, pref) => request<TravelPreference>({ method: 'PUT', url: '/users/me/preferences', data: pref }),
  clearPreference: _userId => request<void>({ method: 'DELETE', url: '/users/me/preferences' }),
  myFavorites: () => request<ApiFavorite[]>({ method: 'GET', url: '/users/me/favorites' }),
  toggleFavorite: async (_userId, id) => {
    const targetType: FavoriteTargetType = await request<BackendHotel>({ method: 'GET', url: '/hotels/' + id })
      .then(() => 'HOTEL' as const, () => 'PLACE' as const)
    await request<{ saved: boolean }>({ method: 'POST', url: '/users/me/favorites/toggle', data: { targetType, targetId: id } })
    return (await request<ApiFavorite[]>({ method: 'GET', url: '/users/me/favorites' })).map(favorite => favorite.targetId)
  },
  toggleMyFavorite: (targetType, targetId) => request<{ saved: boolean }>({ method: 'POST', url: '/users/me/favorites/toggle', data: { targetType, targetId } }),
  recommend: (query, options) => request({ method: 'POST', url: '/ai/recommendations', data: {
    query,
    usePreferences: Boolean(options?.usePreferences),
  }, timeout: aiRequestTimeoutMs }),
  chat: async input => {
    const response = await request<TravelChatResponse>({ method: 'POST', url: '/ai/chat', data: input, timeout: aiRequestTimeoutMs })
    if (response.intent === 'trip_planning' && response.result.type === 'trip_preview' && response.result.preview) {
      const normalizeLocal = (value: string) =>
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?\+07:00$/.test(value)
          ? value.slice(0, 16)
          : toDateTimeInput(value)
      return {
        ...response,
        intent: 'trip_planning',
        result: {
          type: 'trip_preview',
          preview: {
            ...response.result.preview,
            stops: response.result.preview.stops.map(stop => ({
              ...stop,
              start: normalizeLocal(stop.start),
              end: normalizeLocal(stop.end),
            })),
            activities: response.result.preview.activities.map(activity => ({
              ...activity,
              start: normalizeLocal(activity.start),
              end: normalizeLocal(activity.end),
            })),
          },
        },
      }
    }
    return response
  },
  exploreChat: input => request<TravelChatResponse>({ method: 'POST', url: '/ai/explore/chat', data: input, timeout: aiRequestTimeoutMs }),
  exploreRecommendations: (input = {}, signal?: AbortSignal) => request<{ items: TravelRecommendation[]; personalized: boolean; source?: 'ai' | 'rating_fallback' }>({
    method: 'POST',
    url: '/ai/explore/recommendations',
    data: input,
    timeout: aiRequestTimeoutMs,
    signal,
  }),
  recordRecommendationInteraction: (placeId: string, action: 'view' | 'favorite') =>
    request<{ recorded: boolean }>({
      method: 'POST',
      url: '/ai/recommendation-interactions',
      data: { placeId, action },
    }),
  calculateItineraryRoute: (input: RoutePreviewRequest) =>
    request<ItineraryRoutingSummary>({
      method: 'POST',
      url: '/itineraries/route-preview',
      data: input,
      timeout: 30000,
    }),
  plan: input => request({ method: 'POST', url: '/ai/trip-planner', data: input, timeout: aiRequestTimeoutMs }),
  saveItineraryPlan: async (userId, input: SaveItineraryPlanInput): Promise<Itinerary> => {
    const toVietnamTimestamp = (value: string) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
        ? `${value}:00+07:00`
        : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value)
          ? `${value}+07:00`
          : toBackendTime(value)
    const sortedStops = [...input.stops].sort((a, b) => a.start.localeCompare(b.start))
    const stopoversPayload = sortedStops.map((stop, index) => {
      if (!stop.placeId && (!stop.name.trim() || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lng))) {
        throw new DomainError('STOP_LOCATION_REQUIRED', 'Điểm dừng tùy chỉnh cần tên và vị trí trên bản đồ.')
      }
      const stopActivities = input.activities
        .filter(item => item.stopId === stop.id)
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((activity, actIdx) => ({
          activityOrder: actIdx + 1,
          name: activity.name.trim() || stop.name.trim(),
          description: activity.note?.trim() || null,
          startTime: toVietnamTimestamp(activity.start),
          endTime: toVietnamTimestamp(activity.end),
          estimatedCost: activity.cost ?? 0,
          currency: 'VND',
        }))
      return {
        ...(stop.placeId
          ? { placeId: stop.placeId }
          : {
              customName: stop.name.trim(),
              customAddress: stop.address.trim() || null,
              latitude: stop.lat,
              longitude: stop.lng,
            }),
        stopOrder: index + 1,
        arrivalTime: toVietnamTimestamp(stop.start),
        departureTime: toVietnamTimestamp(stop.end),
        description: stop.note?.trim() || null,
        activities: stopActivities,
      }
    })
    const payload = {
      name: input.trip.name.trim(),
      destinationCity: input.trip.city.trim(),
      description: input.trip.note?.trim() || null,
      startDate: input.trip.startDate,
      endDate: input.trip.endDate,
      timezone: 'Asia/Ho_Chi_Minh',
      adultCount: input.trip.adults,
      childCount: input.trip.children,
      budget: input.trip.budget > 0 ? input.trip.budget : null,
      currency: 'VND',
      status: 'SAVED' as const,
      isAiGenerated: input.trip.source === 'demo-planner',
      ...(input.expectedUpdatedAt ? { expectedUpdatedAt: input.expectedUpdatedAt } : {}),
      ...(input.routingSummary !== undefined ? { routingSummary: input.routingSummary } : {}),
      stopovers: stopoversPayload,
    }
    const saved = input.trip.id
      ? await request<BackendItineraryPlan>({ method: 'PUT', url: `/itineraries/${input.trip.id}/plan`, data: payload })
      : await request<BackendItineraryPlan>({ method: 'POST', url: '/itineraries/plan', data: payload })
    return {
      ...input.trip,
      id: saved.itinerary.id,
      userId,
      name: saved.itinerary.name,
      city: saved.itinerary.destinationCity,
      startDate: saved.itinerary.startDate,
      endDate: saved.itinerary.endDate,
      adults: saved.itinerary.adultCount,
      children: saved.itinerary.childCount,
      budget: saved.itinerary.budget ?? input.trip.budget,
      note: saved.itinerary.description ?? '',
      status: saved.itinerary.status,
      source: saved.itinerary.isAiGenerated ? 'demo-planner' : 'manual',
      updatedAt: saved.itinerary.updatedAt,
      routingSummary: saved.itinerary.routingSummary ?? null,
    }
  },
  savePlannedTrip: async (userId, result: PlannerResult) => {
    const saved = await api.saveItineraryPlan(userId, {
      trip: { ...result.trip, id: '', source: 'demo-planner', status: 'SAVED' },
      stops: result.stops,
      activities: result.activities.map(activity => ({ ...activity, cost: activity.cost ?? 0 })),
    })
    return { ...saved, status: 'SAVED' as const }
  },
  saveTrip: async (userId, values) => {
    const payload = { name: values.name, destinationCity: values.city, description: values.note || null, startDate: values.startDate, endDate: values.endDate, adultCount: values.adults, childCount: values.children, budget: values.budget, currency: 'VND', status: values.status }
    const saved = values.id
      ? await request<BackendItinerary>({ method: 'PATCH', url: '/itineraries/' + values.id, data: payload })
      : await request<BackendItinerary>({ method: 'POST', url: '/itineraries', data: payload })
    return { ...values, id: saved.id, userId, city: saved.destinationCity, status: saved.status, source: saved.isAiGenerated ? 'demo-planner' as const : 'manual' as const }
  },
  deleteTrip: (_userId, tripId) => request<void>({ method: 'DELETE', url: '/itineraries/' + tripId }),
  saveStop: async (_userId, stop) => {
    if (!stop.placeId && (!stop.name.trim() || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lng))) throw new DomainError('STOP_LOCATION_REQUIRED', 'Điểm dừng tùy chỉnh cần tên và vị trí trên bản đồ.')
    const payload = { ...(stop.placeId ? { placeId: stop.placeId } : { customName: stop.name.trim(), customAddress: stop.address.trim() || null, latitude: stop.lat, longitude: stop.lng }), stopOrder: stop.order, arrivalTime: toBackendTime(stop.start), departureTime: toBackendTime(stop.end), description: stop.note || null }
    if (stop.id) await request<BackendStopover>({ method: 'PATCH', url: '/itineraries/' + stop.tripId + '/stopovers/' + stop.id, data: payload })
    else await request<BackendStopover>({ method: 'POST', url: '/itineraries/' + stop.tripId + '/stopovers', data: payload })
  },
  deleteStop: (_userId, stopId, tripId) => {
    if (!tripId) throw new DomainError('ITINERARY_REQUIRED', 'Thiếu mã chuyến đi để xóa điểm dừng.')
    return request<void>({ method: 'DELETE', url: '/itineraries/' + tripId + '/stopovers/' + stopId })
  },
  saveActivity: async (_userId, activity) => {
    const payload = { activityOrder: activity.order ?? 1, name: activity.name, description: activity.note || null, startTime: toBackendTime(activity.start), endTime: toBackendTime(activity.end), estimatedCost: activity.cost, currency: 'VND' }
    if (activity.id) await request<BackendActivity>({ method: 'PATCH', url: '/stopovers/' + activity.stopId + '/activities/' + activity.id, data: payload })
    else await request<BackendActivity>({ method: 'POST', url: '/stopovers/' + activity.stopId + '/activities', data: payload })
  },
  deleteActivity: (_userId, activityId, stopId) => {
    if (!stopId) throw new DomainError('STOPOVER_REQUIRED', 'Thiếu mã điểm dừng để xóa hoạt động.')
    return request<void>({ method: 'DELETE', url: '/stopovers/' + stopId + '/activities/' + activityId })
  },
  searchRoomAvailability: query => request({ method: 'GET', url: '/bookings/availability', params: query }),
  notifications: (page = 1, limit = 20) => request({ method: 'GET', url: '/notifications', params: { page, limit } }),
  markNotificationRead: notificationId => request({ method: 'PATCH', url: '/notifications/' + notificationId + '/read' }),
  markAllNotificationsRead: () => request({ method: 'PATCH', url: '/notifications/read-all' }),
  publicHotel: (hotelId, signal) => request<BackendHotel>({ method: 'GET', url: '/hotels/' + hotelId, signal }).then(hotel => mapBackendHotel(hotel)),
  publicHotelsPage: async (query, signal) => {
    const page = await request<Page<BackendHotel>>({
      method: 'GET',
      url: '/hotels',
      params: {
        page: query.page,
        limit: query.limit,
        ...(query.search ? { search: query.search } : {}),
        ...(query.ids?.length ? { ids: query.ids.join(',') } : {}),
        ...(query.view ? { view: query.view } : {}),
        sortBy: query.sortBy ?? 'createdAt',
        sortOrder: query.sortOrder ?? 'DESC',
      },
      signal,
    })
    return {
      data: query.view === 'options'
        ? page.data.map(hotel => mapBackendHotel(hotel))
        : await hydrateHotelCards(page.data, signal),
      meta: page.meta,
    }
  },
  publicHotelsByIds: async (ids, signal) => {
    const unique = [...new Set(ids)]
    if (!unique.length) return []
    const pages = await Promise.all(
      chunkIds(unique).map(batch => api.publicHotelsPage({ page: 1, limit: 100, ids: batch }, signal)),
    )
    const byId = new Map(pages.flatMap(page => page.data).map(hotel => [hotel.id, hotel]))
    return unique.map(id => byId.get(id)).filter((hotel): hotel is Hotel => Boolean(hotel))
  },
  publicHotelsCatalog: async signal => {
    const hotels = await fetchAllPages(page => request<Page<BackendHotel>>({
      method: 'GET', url: '/hotels', params: { page, limit: 100 }, signal,
    }))
    return hydrateHotelCards(hotels, signal)
  },
  publicRoomsCatalog: async signal => {
    const rooms = await fetchAllPages(page => request<Page<BackendRoom>>({
      method: 'GET', url: '/rooms', params: { page, limit: 100 }, signal,
    }))
    return rooms.map(mapBackendRoom)
  },
  publicHotelRooms: async (hotelId, signal) => {
    const rooms = await fetchAllPages(page => request<Page<BackendRoom>>({
      method: 'GET', url: '/rooms', params: { hotelId, page, limit: 100 }, signal,
    }))
    return rooms.map(mapBackendRoom)
  },
  touristBookings: async () => {
    const bookings = await fetchAllPages(page => request<BackendBookingPage>({
      method: 'GET', url: '/bookings', params: { page, limit: 100, sortBy: 'createdAt', sortOrder: 'DESC' },
    }))
    return {
      bookings: bookings.map(mapBackendBooking),
      payments: bookings.map(mapBackendPayment),
      refunds: bookings.map(mapBackendRefund).filter((refund): refund is Refund => refund !== null),
    }
  },
  touristBookingsPage: async (query, signal) => {
    const page = await request<BackendBookingPage>({
      method: 'GET',
      url: '/bookings',
      params: {
        page: query.page,
        limit: query.limit,
        ...(query.search ? { search: query.search } : {}),
        ...(query.status ? { touristStatus: query.status } : {}),
        sortBy: query.sortBy ?? 'createdAt',
        sortOrder: query.sortOrder ?? 'DESC',
      },
      signal,
    })
    return { data: page.data.map(mapBackendBooking), meta: page.meta }
  },
  touristBooking: async bookingId => {
    const result = await request<BackendBooking>({ method: 'GET', url: '/bookings/' + bookingId })
    return { booking: mapBackendBooking(result), payment: mapBackendPayment(result), refund: mapBackendRefund(result), reviewed: false as const }
  },
  createBooking: (_userId, values: BookingInput) => request<BackendBooking>({
    method: 'POST', url: '/bookings',
    data: {
      roomIds: values.roomIds ?? [values.roomId],
      checkInDate: values.checkIn,
      checkOutDate: values.checkOut,
      adultCount: values.adults,
      childCount: values.children,
      ...(values.roomGuests ? { roomGuests: values.roomGuests } : {}),
      guestName: values.guestName,
      guestEmail: values.guestEmail,
      guestPhone: values.guestPhone,
      specialRequests: values.specialRequest || null,
      cancellationPolicyVersion: values.cancellationPolicyVersion,
    },
    headers: { 'Idempotency-Key': values.idempotencyKey ?? crypto.randomUUID() },
  }).then(mapBackendBooking),
  refreshPayosPayment: bookingId => request<ManagedBooking>({ method: 'PUT', url: '/bookings/' + bookingId + '/payment/payos/refresh' }),
  refreshPayosRefund: bookingId => request<ManagedBooking>({ method: 'PUT', url: '/bookings/' + bookingId + '/refund/refresh' }),
  createPayosPayment: bookingId => request({ method: 'PUT', url: '/bookings/' + bookingId + '/payment/payos' }),
  payBooking: async (_userId, bookingId) => {
    await request({ method: 'PUT', url: '/bookings/' + bookingId + '/payment/payos' })
    return request<BackendBooking>({ method: 'GET', url: '/bookings/' + bookingId }).then(mapBackendBooking)
  },
  previewBookingCancellation: async (_userId, bookingId) => request<CancellationPreview>({ method: 'GET', url: '/bookings/' + bookingId + '/cancellation-preview' }),
  cancelBooking: async (_userId, bookingId, previewVersion) => request<BackendBooking>({ method: 'POST', url: '/bookings/' + bookingId + '/cancel', data: { previewVersion } }).then(mapBackendBooking),
  bookingSettings: () => request<BookingSettings>({ method: 'GET', url: '/admin/settings/bookings' }),
  platformSettings: () => request<PlatformSettingSection[]>({ method: 'GET', url: '/admin/settings/integrations' }),
  savePlatformSettings: (section, revision, values) => request<PlatformSettingSection>({ method: 'PUT', url: '/admin/settings/integrations/' + encodeURIComponent(section), data: { revision, values } }),
  publicMapSettings: () => request<{ mapboxToken: string | null }>({ method: 'GET', url: '/public-settings/map' }),
  saveBookingSettings: commissionRate => request<BookingSettings>({ method: 'PUT', url: '/admin/settings/bookings', data: { commissionRate } }),
  automaticSettlementSchedule: () => request<AutomaticSettlementSchedule>({ method: 'GET', url: '/admin/settings/automatic-settlements' }),
  saveAutomaticSettlementSchedule: input => request<AutomaticSettlementSchedule>({ method: 'PUT', url: '/admin/settings/automatic-settlements', data: input }),
  previewAutomaticSettlementSchedule: input => request<AutomaticSettlementPreview>({ method: 'POST', url: '/admin/settings/automatic-settlements/preview', data: input }),
  addReview: (_userId, bookingId, stars, content) => request({ method: 'POST', url: '/bookings/' + bookingId + '/reviews', data: { stars, content } }),
  settlementBatches: filters => request<SettlementBatch[]>({ method: 'GET', url: '/settlements', params: filters }),
  partnerSettlementBatches: () => request<SettlementBatch[]>({ method: 'GET', url: '/settlements/mine' }),
  requestSettlementPayout: (id, revision) => request<SettlementBatch>({ method: 'POST', url: '/settlements/' + id + '/payout', data: { revision } }),
  settlementBatch: id => request<SettlementBatch>({ method: 'GET', url: '/settlements/' + id }),
  createSettlementBatch: input => request<SettlementBatch>({ method: 'POST', url: '/settlements', data: input }),
  previewSettlementBatches: input => request<SettlementPreviewRow[]>({ method: 'POST', url: '/settlements/bulk-preview', data: input }),
  settlementPreviewDetails: (hotelId, input) => request<SettlementPreviewItem[]>({ method: 'GET', url: `/settlements/bulk-preview/${hotelId}`, params: input }),
  createSettlementBatches: input => request<SettlementCreationResult[]>({ method: 'POST', url: '/settlements/bulk', data: input }),
  approveSettlementBatch: id => request<SettlementBatch>({ method: 'POST', url: '/settlements/' + id + '/approve' }),
  startSettlementBatch: id => request<SettlementBatch>({ method: 'POST', url: '/settlements/' + id + '/start' }),
  confirmSettlementBatch: (id, transferReference) => request<SettlementBatch>({ method: 'POST', url: '/settlements/' + id + '/confirm', data: { transferReference } }),
  failSettlementBatch: (id, reason) => request<SettlementBatch>({ method: 'POST', url: '/settlements/' + id + '/fail', data: { reason } }),
}

interface BackendMapPlacePoint {
  id: string; name: string; categoryCode: string | null; categoryName: string | null
  latitude: number; longitude: number
  address?: string | null; city?: string | null; description?: string | null
  averageRating?: number; reviewCount?: number; estimatedVisitDurationMinutes?: number | null
  primaryImageUrl?: string | null; openingHours?: { display?: string } | null
  price?: BackendPlace['price']
}

interface BackendMapPlacePage { data: BackendMapPlacePoint[]; meta: MapPlacePage['meta'] }

export interface PublicPlaceQuery {
  page: number
  limit: number
  ids?: string[]
  search?: string
  city?: string
  categoryCode?: string
  sortBy: 'name' | 'averageRating'
  sortOrder: 'ASC' | 'DESC'
  relevance?: boolean
  searchMode?: 'keyword' | 'semantic'
}

export type PublicPlacePage<T> = Page<T> & { searchMode?: 'semantic' | 'keyword' }

export interface PublicPlaceOptions {
  cities: string[]
  cityCounts?: Record<string, number>
  categories: PlaceCatalogOptions['categories']
  topics?: PlaceCatalogOptions['topics']
}

type PublicPlacesApi = {
  publicPlaces: (query: PublicPlaceQuery, signal?: AbortSignal) => Promise<PublicPlacePage<Destination>>
  exploreRecommendations: (input?: { query?: string; city?: string; categoryCode?: string; preferences?: string[]; excludePlaceIds?: string[] }, signal?: AbortSignal) => Promise<{ items: TravelRecommendation[]; personalized: boolean; source?: 'ai' | 'rating_fallback' }>
  publicPlace: (placeId: string, signal?: AbortSignal) => Promise<Destination>
  similarPlaces: (placeId: string, limit?: number, signal?: AbortSignal) => Promise<Destination[]>
  placeReviews: (
    placeId: string,
    query?: { page?: number; limit?: number; rating?: number },
    signal?: AbortSignal,
  ) => Promise<PlaceReviewsResponse>
  publicPlaceOptions: (signal?: AbortSignal) => Promise<PublicPlaceOptions>
  mapPlaces: (query: MapPlaceQuery, signal?: AbortSignal) => Promise<MapPlacePage>
}

type PlaceTaxonomiesApi = {
  placeCategories: () => Promise<PlaceTaxonomy[]>
  createPlaceCategory: (input: CreatePlaceTaxonomyInput) => Promise<PlaceTaxonomy>
  updatePlaceCategory: (id: string, input: UpdatePlaceTaxonomyInput) => Promise<PlaceTaxonomy>
  deletePlaceCategory: (id: string) => Promise<void>
  placeTopics: () => Promise<PlaceTaxonomy[]>
  createPlaceTopic: (input: CreatePlaceTaxonomyInput) => Promise<PlaceTaxonomy>
  updatePlaceTopic: (id: string, input: UpdatePlaceTaxonomyInput) => Promise<PlaceTaxonomy>
  deletePlaceTopic: (id: string) => Promise<void>
}

export function googleLoginUrl(returnTo: string | null = null): string {
  const startPath = baseURL.replace(/\/+$/, '') + '/auth/google/start'
  if (!returnTo) return startPath
  return startPath + '?' + new URLSearchParams({ returnTo }).toString()
}

export function googleLinkUrl(returnTo: string | null = null): string {
  const startPath = baseURL.replace(/\/+$/, '') + '/auth/google/link/start'
  if (!returnTo) return startPath
  return startPath + '?' + new URLSearchParams({ returnTo }).toString()
}

function mapBackendPlace(place: BackendPlace): Destination {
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
