export type Role = 'tourist' | 'partner' | 'admin'
export type AdminUserRole = 'TOURIST' | 'HOTEL_OWNER' | 'ADMIN'
export type AdminUserStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' | 'DEACTIVATED'
export type AdminUserGender = 'MALE' | 'FEMALE' | 'OTHER' | 'UNDISCLOSED'
export interface AdminUser {
  id: string
  username: string
  email: string
  googleAccountLinked: boolean
  firstName: string | null
  lastName: string | null
  displayName: string | null
  phoneNumber: string | null
  dateOfBirth: string | null
  gender: AdminUserGender | null
  status: AdminUserStatus
  role: AdminUserRole
  isEmailVerified: boolean
  createdAt: string
  updatedAt: string
}
export interface AdminUserPage { data: AdminUser[]; meta: { page: number; limit: number; total: number } }
export interface AdminUserQuery {
  page: number
  limit: number
  search?: string
  status?: AdminUserStatus
  role?: AdminUserRole
  gender?: AdminUserGender
  isEmailVerified?: boolean
  sortBy: 'username' | 'email' | 'displayName' | 'createdAt' | 'updatedAt'
  sortOrder: 'ASC' | 'DESC'
}
export type CreateAdminUserInput = Omit<AdminUser, 'id' | 'googleAccountLinked' | 'role' | 'isEmailVerified' | 'createdAt' | 'updatedAt'> & { password: string }
export type UpdateAdminUserInput = Partial<Omit<AdminUser, 'id' | 'googleAccountLinked' | 'isEmailVerified' | 'createdAt' | 'updatedAt'>>
export type BookingStatus = 'PENDING_PAYMENT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED'
export type PaymentStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED' | 'EXPIRED'
export type RefundStatus = 'PENDING' | 'PROCESSING' | 'REFUNDED' | 'FAILED'
export type SettlementStatus = 'DRAFT' | 'APPROVED' | 'PROCESSING' | 'PAID' | 'FAILED'
export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'NEEDS_INFO'
export type ReviewStatus = 'VISIBLE' | 'HIDDEN' | 'PENDING'

export interface AdminUserMetadata { username: string; googleAccountLinked: boolean; firstName: string | null; lastName: string | null; displayName: string | null; phoneNumber: string | null; dateOfBirth: string | null; gender: AdminUserGender | null; status: AdminUserStatus; role: AdminUserRole; isEmailVerified: boolean; createdAt: string; updatedAt: string }
export interface User { id: string; name: string; email: string; role: Role; phone?: string; avatar?: string; verified: boolean; googleAccountLinked?: boolean; isTwoFactorEnabled?: boolean; passwordHash?: string; deletionRequestedAt?: string; dateOfBirth?: string | null; gender?: AdminUserGender | null; bio?: string | null; adminMetadata?: AdminUserMetadata }
export interface TwoFactorRequired { requiresTwoFactor: true }
export interface TwoFactorSetup { secret: string; otpauthUri: string }
export interface TwoFactorRecoveryCodes { recoveryCodes: string[] }
export interface TwoFactorVerification { user: User; returnTo: string }
export interface UserProfileInput { name: string; phone?: string | null; dateOfBirth?: string | null; gender?: AdminUserGender | null; bio?: string | null }
export type PartnerHotelStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'ACTIVE' | 'REJECTED' | 'INACTIVE' | 'SUSPENDED'
export type HotelDocumentType = 'BUSINESS_LICENSE' | 'HOTEL_LICENSE' | 'OWNERSHIP_DOCUMENT' | 'TAX_DOCUMENT' | 'OTHER'
export interface HotelDocumentFile { id: string; url: string; contentType: string; byteSize: number; width: number; height: number }
export interface PartnerHotelDocument { id: string; documentType: HotelDocumentType; documentNumber: string; fileUrl: string; files?: HotelDocumentFile[]; issuedAt: string | null; expiresAt: string | null; createdAt: string; updatedAt: string }
export interface HotelImage { illustrative?: boolean; id: string; hotelId: string; url: string; previewUrl: string; contentType: string | null; byteSize: number | null; width: number | null; height: number | null; createdAt: string }
export interface RoomImage extends Omit<HotelImage, "hotelId"> { roomId: string; imageOrder: number; sourceUrl: string | null; attributionText: string | null; illustrative: boolean }
export interface HotelOwnerSummary { id: string; name: string; username: string; email: string }
export interface PartnerHotel { latitude?: number | null; longitude?: number | null; id: string; ownerUserId: string; owner?: HotelOwnerSummary | null; placeId: string | null; name: string; legalName: string; taxCode: string; description: string | null; address: string; phoneNumber: string; email: string; starRating: number | null; checkInTime: string; checkOutTime: string; status: PartnerHotelStatus; submittedAt: string | null; reviewedAt: string | null; reviewedBy: string | null; rejectionReason: string | null; documents: PartnerHotelDocument[]; images: HotelImage[]; createdAt: string; updatedAt: string }
export interface PartnerHotelPage { data: PartnerHotel[]; meta: { page: number; limit: number; total: number } }
export interface PartnerHotelQuery { page: number; limit: number; search?: string; status?: PartnerHotelStatus; view?: 'full' | 'options'; sortBy: 'createdAt' | 'name' | 'status'; sortOrder: 'ASC' | 'DESC' }
export interface PartnerHotelInput { latitude?: number | null; longitude?: number | null; placeId?: string | null; name: string; legalName: string; taxCode: string; description?: string | null; address: string; phoneNumber: string; email: string; starRating?: number | null; checkInTime: string; checkOutTime: string }
export interface PartnerHotelDocumentInput { documentType: HotelDocumentType; documentNumber: string; fileUrl: string; issuedAt?: string | null; expiresAt?: string | null }
export type HotelDocumentUploadInput = Omit<PartnerHotelDocumentInput, 'fileUrl'>
export type AdminHotelReviewAction = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'REACTIVATED' | 'DEACTIVATED'
export type AdminHotelReviewCommand = 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REACTIVATE'
export interface AdminHotelReviewHistory { id: string; hotelId: string; actorUserId: string; action: AdminHotelReviewAction; reason: string | null; createdAt: string }
export type RoomOperationalStatus = 'AVAILABLE' | 'MAINTENANCE' | 'OUT_OF_SERVICE'
export interface AmenityOption { id: string; code: string; name: string }
export interface BankOption { bin: string; code: string; shortName: string; name: string }
export interface HotelOwnerProfile { userId: string; bankName: string | null; bankBin?: string | null; bankAccountNumber: string | null; bankAccountHolder: string | null }
export interface HotelOwnerPage { data: HotelOwnerProfile[]; meta: { page: number; limit: number; total: number } }
export interface ManagedRoom { id: string; hotelId: string; roomNumber: string; maxOccupancy: number; areaM2: number | null; pricePerNight: number; currency: string; description: string | null; operationalStatus: RoomOperationalStatus; roomType: string; amenities: AmenityOption[]; createdAt: string; updatedAt: string; imageUrl?: string | null }
export interface ManagedRoomPage { data: ManagedRoom[]; meta: { page: number; limit: number; total: number } }
export interface ManagedRoomInput { hotelId: string; roomNumber: string; maxOccupancy: number; areaM2?: number | null; pricePerNight: number; currency: string; description?: string | null; operationalStatus: RoomOperationalStatus; roomType: string; amenityIds: string[] }
export interface RoomGuestPolicy { id: string; hotelId: string; roomType: string; maxAdults: number; maxChildren: number; adultAgeFrom: number; createdAt: string; updatedAt: string }
export interface CreateManagedRoomBatchInput extends Omit<ManagedRoomInput, 'roomNumber' | 'maxOccupancy'> {
  roomNumbers: string[]
  guestPolicy: Pick<RoomGuestPolicy, 'maxAdults' | 'maxChildren' | 'adultAgeFrom'>
}
export type RoomGuestPolicyInput = Pick<RoomGuestPolicy, 'hotelId' | 'roomType' | 'maxAdults' | 'maxChildren' | 'adultAgeFrom'>
export interface RoomGuestAllocation { roomId: string; adultCount: number; childAges: number[] }
export interface CancellationPolicyTier { upToHours: number | null; feePercent: number | null }
export interface CancellationPolicy { id: string; hotelId: string; name: string; cancelHours: number; penaltyPercent: number; cancellationAllowed: boolean; tiers?: CancellationPolicyTier[]; description: string | null; isActive: boolean; createdAt: string; updatedAt: string }
export interface CancellationPolicyInput { hotelId: string; name: string; cancelHours?: number; penaltyPercent?: number; cancellationAllowed?: boolean; tiers?: CancellationPolicyTier[]; description?: string | null; isActive?: boolean }
export interface CancellationPolicyScheduleRule { id: string; name: string; cancelHours: number; penaltyPercent: number; cancellationAllowed: boolean; tiers?: CancellationPolicyTier[]; description: string | null }
export interface CancellationPolicySchedule { hotelId: string; version: string; complete: boolean; issue: string | null; rules: CancellationPolicyScheduleRule[] }
export interface CancellationPolicySnapshot { version: string; basis?: 'HOURS_AFTER_BOOKING' | 'HOURS_BEFORE_CHECK_IN'; cancelHours?: number; penaltyPercent?: number; cancellationAllowed?: boolean; policyName?: string; policyDescription?: string | null; inclusiveHourLimits?: true; timezone: 'Asia/Ho_Chi_Minh'; checkInTime: string; rules: Array<{ id: string; name: string; cancelHours?: number; penaltyPercent?: number; minHoursAfterBooking?: number; maxHoursAfterBooking?: number | null; minHoursBeforeCheckIn?: number; maxHoursBeforeCheckIn?: number | null; cancellationAllowed: boolean; cancellationFeeRate: number | null; description: string | null }> }
export type ManagedBookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED'
export type ManagedPaymentStatus = 'PENDING' | 'PAYMENT_PENDING' | 'PAID' | 'FAILED' | 'EXPIRED'
export type ManagedRefundStatus = 'NONE' | 'PENDING' | 'PROCESSING' | 'REFUNDED' | 'FAILED'
export type ManagedSettlementStatus = 'PENDING' | 'PROCESSING' | 'SETTLED' | 'FAILED'
export interface ManagedBookingRoom { id: string; roomId: string; roomNumberSnapshot: string; roomTypeSnapshot: string; maxOccupancySnapshot: number; adultCount?: number | null; maxAdultsSnapshot?: number | null; maxChildrenSnapshot?: number | null; adultAgeFromSnapshot?: number | null; freeChildMaxAgeSnapshot?: number | null; childSurchargePerNightSnapshot?: number | null; childGuests?: Array<{ ageAtCheckIn: number; surchargePerNightSnapshot: number }>; pricePerNight: number; currency: string; numberOfNights: number; subtotal: number }
export interface ManagedBooking { id: string; hotelId: string; hotelName?: string | null; touristId: string; bookingCode: string; createdAt: string; checkInDate: string; checkOutDate: string; adultCount: number; childCount: number; guestName: string; guestEmail: string; guestPhone: string; specialRequests: string | null; bookingStatus: ManagedBookingStatus; cancelledAt: string | null; totalAmount: number; currency: string; amount: number; paymentMethod: string | null; paymentStatus: ManagedPaymentStatus; paidAt: string | null; settlementBaseAmount: number | null; commissionAmount: number | null; partnerReceivableAmount: number | null; settlementStatus: ManagedSettlementStatus; settledAt: string | null; cancellationPolicyId: string | null; cancellationFeeRateSnapshot: number | null; cancellationDescriptionSnapshot: string | null; cancellationFeeAmount: number | null; refundAmount: number | null; refundReason: string | null; refundStatus: ManagedRefundStatus; manualRefund: boolean; hasRefundDestination?: boolean; paymentProvider?: 'PAYOS' | 'LEGACY_LIVE' | 'LEGACY_TEST' | null; refundRequestedAt: string | null; refundProcessingAt: string | null; refundAttempt: number; refundFailureReason: string | null; refundFailedAt: string | null; refundedAt: string | null; refundTransactionId: string | null; roomItems: ManagedBookingRoom[] }
export interface BookingListQuery { page: number; limit: number; search?: string; hotelId?: string; bookingStatus?: ManagedBookingStatus; paymentStatus?: ManagedPaymentStatus; settlementStatus?: ManagedSettlementStatus; refundStatus?: ManagedRefundStatus; createdFrom?: string; createdTo?: string; sortBy: 'createdAt' | 'bookingCode' | 'totalAmount' | 'amount'; sortOrder: 'ASC' | 'DESC' }
export interface TouristBookingQuery {
  page: number
  limit: number
  search?: string
  status?: BookingStatus
  sortBy?: 'createdAt' | 'bookingCode' | 'totalAmount' | 'amount'
  sortOrder?: 'ASC' | 'DESC'
}
export interface PreferenceTaxonomy { code: string; name: string }
export interface PlaceTaxonomy extends PreferenceTaxonomy { id: string; description: string | null }
export interface CreatePlaceTaxonomyInput { code: string; name: string; description: string | null }
export interface UpdatePlaceTaxonomyInput { name?: string; description?: string | null }
export interface PreferenceOptions { categories: PreferenceTaxonomy[]; topics: PreferenceTaxonomy[] }
export interface TravelPreference { userId: string; categories: PreferenceTaxonomy[]; topics: PreferenceTaxonomy[]; budget: number; style: string; transport: string; destinations: string[] }
export interface TravelPreferenceInput { categoryCodes: string[]; topicCodes: string[]; budget: number; style: string; transport: string; destinations: string[] }
export type PlaceWeekday = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday'
export interface PlaceOpeningPeriod { start: string; end: string }
export type PlaceWeeklyOpeningHours = Partial<Record<PlaceWeekday, PlaceOpeningPeriod[]>>
export interface PlaceReview {
  id: string
  placeId?: string
  userId?: string | null
  authorName?: string
  isAnonymous?: boolean
  rating: number
  text: string
  occurredAt: string | null
}
export interface PlaceReviewDistribution {
  1: number
  2: number
  3: number
  4: number
  5: number
}
export interface PlaceReviewsSummary {
  averageRating: number
  totalCount: number
  distribution: PlaceReviewDistribution
}
export interface PlaceReviewsResponse {
  total: number
  items: PlaceReview[]
  meta?: { page: number; limit: number; total: number }
  summary?: PlaceReviewsSummary
}
export interface PlaceImageItem {
  imageUrl: string
  isPrimary: boolean
  altText: string | null
  attributionText: string | null
}
export interface PlaceReferencePrice {
  id: string
  costType: string
  isFree: boolean
  minPrice: number
  maxPrice: number
  currency: string
  pricingUnit: string
  description: string | null
  priceSource: string | null
  validFrom: string | null
  validUntil: string | null
}
export interface Destination {
  id: string
  name: string
  city: string
  region: string
  category: string
  categories?: PlaceCatalogOption[]
  description: string
  tags: string[]
  price: number
  referencePrices?: PlaceReferencePrice[]
  openingHours?: string
  openingHoursWeekly?: PlaceWeeklyOpeningHours | null
  image?: string
  images?: PlaceImageItem[]
  rating?: number
  reviewCount?: number
  estimatedVisitDurationMinutes?: number
  lat?: number
  lng?: number
  aiReason?: string | null
}
export interface MapPlacePoint { id: string; source: 'MAPBOX' | 'BACKEND'; name: string; categoryCode: string | null; categoryName: string | null; lat: number; lng: number; address?: string | null; city?: string | null; description?: string | null; rating?: number; reviewCount?: number; estimatedVisitDurationMinutes?: number | null; image?: string | null; openingHours?: string; price?: number }
export interface MapPlaceQuery { bbox: [number, number, number, number]; zoom: number; categoryCodes: string[]; view?: 'marker' | 'card' }
export interface MapPlacePage { data: MapPlacePoint[]; meta: { returned: number; limit: number; truncated: boolean; zoom: number; provider?: 'MAPBOX' | 'BACKEND_FALLBACK' } }
export type PlaceStatus = 'ACTIVE' | 'INACTIVE'
export interface PlaceCatalogOption { code: string; name: string }
export interface PlaceCatalogOptions { cities: string[]; cityCounts?: Record<string, number>; categories: PlaceCatalogOption[]; topics: PlaceCatalogOption[] }
export interface AdminPlace {
  id: string; name: string; city: string | null; category: string | null; address: string | null
  latitude: number | null; longitude: number | null; status: PlaceStatus; description: string | null
  countryCode: string | null; provinceCode: string | null; timezone: string | null
  categories: PlaceCatalogOption[]; tags: string[]; amenities: string[]
  images: Array<{ imageUrl: string; isPrimary: boolean; altText: string | null; attributionText: string | null }>
  openingHours: { display?: string } | null; bestVisitTimes: string[]; suitableFor: string[]
  contact: { phone: string | null; website: string | null }
  price: { isFree: boolean; minPrice: number; maxPrice: number; currency: string; pricingUnit: string; description: string | null } | null
}
export interface PlaceAdminListItem {
  id: string; name: string; city: string | null; category: string | null; address: string | null
  latitude: number | null; longitude: number | null; status: PlaceStatus; averageRating: number
  reviewCount: number; primaryImageUrl: string | null
  price: { isFree: boolean; minPrice: number; maxPrice: number; currency: string; pricingUnit: string; description: string | null } | null
}
export interface PlaceAdminInput {
  name: string; city: string; description: string; address: string; countryCode: string
  provinceCode: string; timezone: string; latitude: number; longitude: number; status: PlaceStatus
  openingTime: string; categoryCode: string; topicCodes: string[]; imageUrl: string | null
  imageAltText: string | null
  referencePrice: { minPrice: number; maxPrice: number; currency: string; pricingUnit: string; description: string } | null
}
export type PlaceAdminRequest = Omit<PlaceAdminInput, 'address' | 'description' | 'openingTime' | 'imageUrl'> & {
  address: string | null; description: string | null; openingTime: string | null
  imageUrl?: string | null
}
export interface CancellationTerms { basis?: 'HOURS_AFTER_BOOKING' | 'HOURS_BEFORE_CHECK_IN'; freeForHoursAfterBooking?: number; freeUntilHours?: number; lateFeeRate: number; checkInHour?: number }
export interface Hotel { imageIllustrative?: boolean; id: string; name: string; city: string; area: string; address: string; description: string; stars: number; rating?: number; minPrice?: number; amenities: string[]; image?: string; partnerId: string; cancellationPolicy: string; cancellationTerms: CancellationTerms; placeId?: string; lat?: number; lng?: number }
export interface HotelRoomSummary { hotelId: string; minPricePerNight: number | null; amenities: string[] }
export interface RoomType { id: string; hotelId: string; name: string; description: string; capacity: number; area: number; bed: string; basePrice: number; amenities: string[]; image?: string; roomNumber?: string; operationalStatus?: RoomOperationalStatus }
export interface RoomInventory { roomId: string; date: string; offered: number; price: number; revision: number }
export interface Restaurant { id: string; name: string; city: string; area: string; cuisine: string; description: string; price: number; openingHours: string; rating?: number; image?: string }
export type RoutingProfile = 'driving' | 'walking' | 'cycling'
export type RoutingSummarySource = 'mapbox_directions' | 'ai_preview'
export type MapRouteDisplayScope = 'active_day' | 'all_days'

export interface ItineraryRoutingLeg {
  fromOrder: number
  toOrder: number
  distanceKm: number
  durationMinutes: number
}

export interface ItineraryRoutingReturnLeg {
  distanceKm: number | null
  durationMinutes: number | null
}

export interface ItineraryRoutingGeometry {
  type: 'LineString'
  coordinates: [number, number][]
}

export interface ItineraryRoutingDaySummary {
  date: string
  profile: RoutingProfile
  source: RoutingSummarySource
  signature: string
  stopCount: number
  totalDistanceKm: number | null
  totalTravelMinutes: number | null
  legs: ItineraryRoutingLeg[]
  returnLeg?: ItineraryRoutingReturnLeg | null
  geometry: ItineraryRoutingGeometry | null
  warnings?: string[]
}

export interface ItineraryRoutingSummary {
  version: 1
  defaultProfile: RoutingProfile
  calculatedAt: string
  totalDistanceKm: number | null
  totalTravelMinutes: number | null
  days: ItineraryRoutingDaySummary[]
}

export interface RoutePreviewRequest {
  profile: RoutingProfile
  days: Array<{
    date: string
    stops: Array<{ stopOrder: number; latitude: number; longitude: number }>
  }>
}

export interface SuggestedChatAction {
  id: string
  label: string
  kind: 'button' | 'select' | 'compare' | 'window' | 'date'
  options: Array<{ id: string; label: string }>
  minSelections: number
  maxSelections: number
  start?: string
  end?: string
}

export interface ChatActionValues {
  selectedIds?: string[]
  start?: string
  end?: string
  date?: string
}

export interface TravelActivity { id: string; stopId: string; name: string; start: string; end: string; placeId?: string; order?: number; note: string; cost: number }
export interface Stopover { id: string; tripId: string; placeId?: string; name: string; address: string; lat?: number; lng?: number; start: string; end: string; order: number; note: string; distanceKmFromPrevious?: number | null; travelMinutesFromPrevious?: number | null }
export interface Itinerary { id: string; userId: string; name: string; city: string; startDate: string; endDate: string; adults: number; children: number; budget: number; note: string; source: 'manual' | 'demo-planner'; status: 'DRAFT' | 'SAVED' | 'ARCHIVED'; updatedAt?: string; routingSummary?: ItineraryRoutingSummary | null; isShared?: boolean; shareToken?: string | null; sharedAt?: string | null }
export interface ShareItineraryResult { shareToken: string; shareUrl: string; isShared: boolean; sharedAt: string }
export interface SharedItineraryView {
  name: string
  destinationCity: string
  description: string | null
  startDate: string
  endDate: string
  timezone: string
  adultCount: number
  childCount: number
  budget: number | null
  currency: string
  isAiGenerated: boolean
  routingSummary: ItineraryRoutingSummary | null
  sharedAt: string
  stopovers: Array<{
    id: string
    placeId: string | null
    customName: string | null
    customAddress: string | null
    latitude: number | null
    longitude: number | null
    stopOrder: number
    arrivalTime: string
    departureTime: string
    description: string | null
  }>
  activities: Array<{
    id: string
    stopoverId: string
    activityOrder: number
    name: string
    description: string | null
    startTime: string
    endTime: string
    estimatedCost: number | null
    currency: string
  }>
}
export interface PlaceDistanceResult {
  placeId: string
  straightLineKm: number
  routeDistanceKm: number | null
  travelMinutes: number | null
  profile: RoutingProfile
  source: 'mapbox_directions' | 'haversine'
  geometry: ItineraryRoutingGeometry | null
}
export interface Booking { id: string; bookingCode?: string; userId: string; hotelId: string; hotelName?: string; roomId: string; roomIds?: string[]; roomTypes?: string[]; bookedRooms?: Array<{ roomId: string; name: string; roomNumber?: string }>; roomGuests?: RoomGuestAllocation[]; checkIn: string; checkOut: string; rooms: number; adults: number; children: number; guestName: string; guestEmail: string; guestPhone: string; specialRequest: string; total: number; nightlyPrices: number[]; status: BookingStatus; holdExpiresAt: string; createdAt: string; cancelledAt?: string; cancellationFee?: number; cancellationAllowedNow?: boolean; cancellationUnavailableReason?: string | null; cancellationFeeAmountNow?: number | null; cancellationPolicySnapshot?: CancellationPolicySnapshot; cancellationRulesSnapshot?: CancellationPolicySnapshot['rules']; policySnapshot: string; policyTermsSnapshot: CancellationTerms; refundId?: string; tripId?: string }
export interface Payment { id: string; bookingId: string; status: PaymentStatus; amount: number; createdAt: string; reference?: string }
export interface Refund { id: string; bookingId: string; status: RefundStatus; amount: number; createdAt: string; needsDestinationVerification?: boolean; failureReason?: string; failedAt?: string; reference?: string }
export interface CancellationPreview {
  version: string
  currency: string
  policyName: string
  policyDescription: string | null
  feeRate: number
  paidAmount: number
  feeAmount: number
  refundAmount: number
  refundMethod: 'ORIGINAL_BANK_ACCOUNT' | 'TO_BE_CONFIRMED' | null
}
export interface Notification { id: string; type: 'BOOKING_CREATED' | 'PAYMENT_SUCCEEDED' | 'BOOKING_CONFIRMED' | 'BOOKING_CANCELLED' | 'REFUND_PROCESSING' | 'REFUND_SUCCEEDED' | 'REFUND_FAILED'; title: string; message: string; link: string; readAt: string | null; createdAt: string }
export interface Review { id: string; bookingId: string; bookingCode?: string; hotelId: string; hotelName?: string; userId: string; reviewerName?: string; reviewerEmail?: string | null; stars: number; content: string; status: ReviewStatus; moderationReason?: string | null; moderatedBy?: string | null; moderatedAt?: string | null; updatedAt?: string; createdAt: string }
export type ReviewModerationAction = 'APPROVE' | 'HIDE' | 'RESTORE'
export interface ReviewManagementQuery { page: number; limit: number; hotelId?: string; status?: ReviewStatus; stars?: number; search?: string; createdFrom?: string; createdTo?: string; sortBy: 'createdAt' | 'stars'; sortOrder: 'ASC' | 'DESC' }
export interface ReviewSummary { hotelId: string; averageRating: number; visibleCount: number; pendingCount?: number }
export interface ReviewModerationHistory { id: string; reviewId: string; actorUserId: string; action: ReviewModerationAction; reason: string | null; createdAt: string }
export type ReportGroupBy = 'day' | 'week' | 'month'
export interface ReportQuery { from: string; to: string; hotelId?: string; groupBy: ReportGroupBy }
export interface ReportCurrencySummary { currency: string; paidBookingCount: number; paidAmount: number; pendingSettlementBookingCount: number; pendingSettlementAmount: number; refundedBookingCount: number; refundAmount: number; settledBookingCount: number; settlementBaseAmount: number; commissionAmount: number; partnerReceivableAmount: number }
export interface ReportHotelSummary extends ReportCurrencySummary { hotelId: string; hotelName: string; bookingCount: number }
export interface ReportSummary { from: string; to: string; bookingCount: number; bookingStatusCounts: Record<ManagedBookingStatus, number>; financialByCurrency: ReportCurrencySummary[]; hotels: ReportHotelSummary[] }
export interface ReportBookingTrendPoint { period: string; bookingCount: number; statusCounts: Record<ManagedBookingStatus, number> }
export interface ReportFinancialTrendPoint { period: string; currency: string; paidAmount: number; refundAmount: number; settlementBaseAmount: number; commissionAmount: number; partnerReceivableAmount: number }
export interface ReportTimeseries { groupBy: ReportGroupBy; bookingTrend: ReportBookingTrendPoint[]; financialTrend: ReportFinancialTrendPoint[] }
export interface Partner { id: string; userId: string; name: string; email: string; type: string; status: VerificationStatus; hotelIds: string[]; bankName: string; bankLast4: string; commissionRate: number; registeredAt: string; note?: string; revision: number }
export interface ServiceCategory { id: string; name: string; description: string; active: boolean }
export interface TravelService { id: string; name: string; categoryId: string; partnerId: string; city: string; price: number; active: boolean }
export interface Settlement { id: string; partnerId: string; hotelId: string; periodStart: string; periodEnd: string; bookingIds: string[]; gross: number; commission: number; adjustment: number; net: number; status: SettlementStatus; revision: number; transferReference?: string }
export interface BookingSettings { commissionRate: number; updatedAt: string | null }
export interface AutomaticSettlementCadence { frequency: 'WEEKLY' | 'MONTHLY'; day: number; runTime: string }
export interface AutomaticSettlementScheduleInput extends AutomaticSettlementCadence { enabled: boolean; hotelIds: string[] | null; revision: number }
export interface AutomaticSettlementPreview { nextRunAt: string | null; nextPeriod: { periodStart: string; periodEnd: string } | null }
export interface AutomaticSettlementSchedule extends AutomaticSettlementScheduleInput, AutomaticSettlementPreview {
  timeZone: string
  lastRunAt: string | null
  lastRunIssues: Array<{ hotelId: string; hotelName: string }>
}
export type PlatformSettingValue = string | number | boolean
export interface PlatformSettingOption {
  value: string
  label: string
}
export interface PlatformSettingField {
  key: string
  label: string
  kind: 'text' | 'secret' | 'number' | 'boolean' | 'select'
  value: PlatformSettingValue | null
  configured: boolean
  readOnly: boolean
  min?: number
  max?: number
  options?: PlatformSettingOption[]
}
export interface PlatformSettingSection {
  section: string
  label: string
  description: string
  revision: number
  updatedAt: string | null
  fields: PlatformSettingField[]
}
export interface SettlementBatchItem { id: string; settlementBatchId: string; bookingId: string; bookingCodeSnapshot: string; checkOutDateSnapshot: string; paymentReferenceSnapshot: string | null; currencySnapshot: string; grossAmount: number; commissionRateSnapshot: number; commissionAmount: number; netAmount: number; createdAt: string }
export interface SettlementBatchEvent { id: string; settlementBatchId: string; fromStatus: SettlementStatus | null; toStatus: SettlementStatus; actorUserId: string | null; note: string | null; transferReference: string | null; createdAt: string }
interface SettlementHotel { hotelId: string; hotelName?: string }
export interface SettlementPeriod { periodStart: string; periodEnd: string }
export type SettlementPreviewInput = SettlementPeriod & ({ scope: 'SELECTED'; hotelIds: string[] } | { scope: 'ALL' })
export type SettlementPreviewDetailsInput = SettlementPeriod & { version: string }
export type SettlementBulkInput = SettlementPeriod & { hotels: { hotelId: string; version: string }[] }
type SettlementPreviewIssue = SettlementHotel & (
  | { status: 'EXISTS'; batchId: string }
  | { status: 'SKIPPED' | 'FAILED'; reason: string }
)
export type SettlementPreviewReady = SettlementHotel & {
  status: 'READY'; version: string; currency: string; bookingCount: number; grossAmount: number; commissionAmount: number; netAmount: number
}
export type SettlementPreviewRow = SettlementPreviewIssue | SettlementPreviewReady
export interface SettlementPreviewItem {
  bookingCode: string
  checkOutDate: string
  grossAmount: number
  commissionRate: number
  commissionAmount: number
  netAmount: number
}
export type SettlementCreationResult = SettlementPreviewIssue | (SettlementHotel & { status: 'CREATED'; batchId: string })
export interface SettlementBatch { id: string; hotelId: string; hotelNameSnapshot: string; ownerUserId: string; periodStart: string; periodEnd: string; currency: string; bookingCount: number; grossAmount: number; commissionAmount: number; adjustmentAmount: number; netAmount: number; status: SettlementStatus; automatic?: boolean; bankNameSnapshot: string; bankAccountNumberSnapshot: string; bankAccountHolderSnapshot: string; approvedBy: string | null; approvedAt: string | null; processingAt: string | null; paidAt: string | null; failedAt: string | null; failureReason: string | null; transferReference: string | null; transferMode?: 'MANUAL' | 'LEGACY_SIMULATED' | 'PAYOS'; payoutUnavailableReason?: string | null; providerTransferId?: string | null; revision: number; createdAt: string; updatedAt: string; items: SettlementBatchItem[]; events: SettlementBatchEvent[] }

export interface AppData {
  version: number
  users: User[]
  preferences: TravelPreference[]
  destinations: Destination[]
  hotels: Hotel[]
  rooms: RoomType[]
  inventory: RoomInventory[]
  restaurants: Restaurant[]
  trips: Itinerary[]
  stops: Stopover[]
  activities: TravelActivity[]
  bookings: Booking[]
  payments: Payment[]
  refunds: Refund[]
  reviews: Review[]
  partners: Partner[]
  categories: ServiceCategory[]
  services: TravelService[]
  settlements: Settlement[]
  favorites: Record<string, string[]>
}

export interface PlannerInput { city: string; startDate: string; endDate: string; adults: number; children: number; budget: number; interests: string[]; style: string; note: string }
export interface TravelRecommendation {
  id: string
  type: 'destination' | 'hotel' | 'restaurant'
  name: string
  city: string
  address?: string | null
  category?: string | null
  lat?: number | null
  lng?: number | null
  rating?: number | null
  reviewCount?: number
  image?: string | null
  openingHours?: string | null
  bestVisitTimes?: string[]
  estimatedVisitDurationMinutes?: number | null
  price: number | null
  tags: string[]
  description: string
  score: number
  reason: string
}
export interface ExploreChatInput { message: string; mode?: 'search' | 'recommendation'; conversationId?: string; preferences?: string[]; city?: string }
export interface CurrentTripDraftStopSnapshot { placeId: string; start: string; end: string; note?: string }
export interface CurrentTripDraftSnapshot { city: string; startDate: string; endDate: string; adults: number; children: number; budget?: number; note?: string; interests?: string[]; stops: CurrentTripDraftStopSnapshot[] }
export interface TravelChatInput {
  requestId?: string
  actionId?: string
  actionValues?: ChatActionValues
  message: string
  intent: 'recommendation' | 'trip_planning'
  usePreferences?: boolean
  preferences?: string[]
  conversationId?: string
  draftId?: string
  expectedVersion?: number
  syncSnapshot?: boolean
  currentDraft?: CurrentTripDraftSnapshot
  planner?: PlannerInput
}
export interface PlannerResult {
  trip: Itinerary
  stops: Stopover[]
  activities: Array<Omit<TravelActivity, 'cost'> & { cost: number | null }>
  totalCost: number | null
  draftId?: string
  draftVersion?: number
  changedDay?: number | null
  totalDistanceKm?: number | null
  routingDays?: Array<{
    date: string
    totalDistanceKm: number | null
    totalTravelMinutes: number | null
    returnLeg?: { distanceKm: number | null; travelMinutes: number | null } | null
  }>
  explanation: string
  warnings?: string[]
  costBreakdown?: { lodging: number; food: number; activities: number }
  reasons?: Record<string, string>
  input?: PlannerInput
}
export interface SaveItineraryPlanInput {
  trip: Itinerary
  stops: Stopover[]
  activities: TravelActivity[]
  expectedUpdatedAt?: string
  routingSummary?: ItineraryRoutingSummary | null
}
interface TravelChatResponseBase {
  discoveryMode?: 'search' | 'recommendation'
  suggestedActions?: SuggestedChatAction[]
  conversationId: string
  status: string
  message: string
  messageSource: 'gemini' | 'template_fallback' | 'template' | 'workflow'
  degraded: boolean
}
export type TravelChatResponse =
  | (TravelChatResponseBase & { intent: 'recommendation'; result: { type: 'recommendation'; pois: TravelRecommendation[] } })
  | (TravelChatResponseBase & { intent: 'trip_planning'; result: { type: 'trip_preview'; preview: PlannerResult | null } })
export interface BookingInput { hotelId: string; roomId: string; roomIds?: string[]; roomGuests?: RoomGuestAllocation[]; idempotencyKey?: string; cancellationPolicyVersion?: string; checkIn: string; checkOut: string; rooms: number; adults: number; children: number; guestName: string; guestEmail: string; guestPhone: string; specialRequest: string }
export interface AppError { code: string; message: string; status?: number }
