import type { HotelLocationResult } from '@/lib/hotel-location-search'
import type { DataPage } from '@/lib/pagination'
import type {
  AdminHotelReviewCommand,
  AdminHotelReviewHistory,
  AdminPlace,
  AdminUser,
  AdminUserPage,
  AdminUserQuery,
  AmenityOption,
  AutomaticSettlementCadence,
  AutomaticSettlementPreview,
  AutomaticSettlementSchedule,
  AutomaticSettlementScheduleInput,
  BankOption,
  Booking,
  BookingInput,
  BookingListQuery,
  BookingSettings,
  CancellationPolicy,
  CancellationPolicyInput,
  CancellationPolicySchedule,
  CancellationPolicySnapshot,
  CancellationPreview,
  CreateAdminUserInput,
  CreateManagedRoomBatchInput,
  CreatePlaceTaxonomyInput,
  Destination,
  Hotel,
  HotelDocumentUploadInput,
  HotelOwnerPage,
  HotelOwnerProfile,
  Itinerary,
  ItineraryRoutingSummary,
  ManagedBooking,
  ManagedRoom,
  ManagedRoomInput,
  ManagedRoomPage,
  MapPlacePage,
  MapPlaceQuery,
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
  PlaceImageItem,
  PlaceReferencePrice,
  PlaceReviewsResponse,
  PlaceReviewsSummary,
  PlaceTaxonomy,
  PlaceWeeklyOpeningHours,
  PlannerInput,
  PlannerResult,
  PlatformSettingSection,
  PlatformSettingValue,
  PreferenceOptions,
  Refund,
  ReportQuery,
  ReportSummary,
  ReportTimeseries,
  Review,
  ReviewManagementQuery,
  ReviewModerationAction,
  ReviewModerationHistory,
  ReviewSummary,
  RoomGuestPolicy,
  RoomGuestPolicyInput,
  RoomImage,
  RoomType,
  RoutePreviewRequest,
  SaveItineraryPlanInput,
  SettlementBatch,
  SettlementBulkInput,
  SettlementCreationResult,
  SettlementPreviewDetailsInput,
  SettlementPreviewInput,
  SettlementPreviewItem,
  SettlementPreviewRow,
  SettlementStatus,
  PlaceDistanceResult,
  ShareItineraryResult,
  SharedItineraryView,
  Stopover,
  TouristBookingQuery,
  TravelActivity,
  TravelChatInput,
  TravelChatResponse,
  TravelPreference,
  TravelPreferenceInput,
  TravelRecommendation,
  TwoFactorRecoveryCodes,
  TwoFactorRequired,
  TwoFactorSetup,
  TwoFactorVerification,
  UpdateAdminUserInput,
  UpdatePlaceTaxonomyInput,
  User,
  UserProfileInput,
} from '@/types/domain'

export interface ApiPage<T> {
  data: T[]
  meta: { page: number; limit: number; total: number }
}

export interface BackendHotel {
  id: string
  placeId?: string | null
  name: string
  description: string | null
  address: string
  starRating: number | null
  checkInTime: string
  images: PartnerHotel['images']
  latitude?: number | null
  longitude?: number | null
}

export interface BackendRoom {
  id: string
  hotelId: string
  maxOccupancy: number
  pricePerNight: number
  areaM2?: number | null
  description: string | null
  roomType: string
  roomNumber: string
  imageUrl?: string | null
  operationalStatus: 'AVAILABLE' | 'MAINTENANCE' | 'OUT_OF_SERVICE'
  amenities: Array<{ id: string; code: string; name: string }>
}

export interface BackendPlace {
  id: string
  name: string
  city: string | null
  category: string | null
  categories?: Array<{ code: string; name: string }>
  address: string | null
  description?: string | null
  primaryImageUrl?: string | null
  images?: PlaceImageItem[]
  tags?: string[]
  latitude?: number | null
  longitude?: number | null
  averageRating?: number
  openingHours?: { display?: string; weekly?: PlaceWeeklyOpeningHours } | null
  reviewCount?: number
  estimatedVisitDurationMinutes?: number | null
  status?: 'ACTIVE' | 'INACTIVE'
  aiReason?: string | null
  price?: {
    isFree: boolean
    minPrice: number
    maxPrice: number
    currency: string
    pricingUnit?: string
    description?: string | null
  } | null
  referencePrices?: PlaceReferencePrice[]
}

export interface BackendPlaceReviewsPage {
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

export interface BackendItinerary {
  id: string
  touristUserId: string
  name: string
  destinationCity: string
  description: string | null
  startDate: string
  endDate: string
  adultCount: number
  childCount: number
  budget: number | null
  status: 'DRAFT' | 'SAVED' | 'ARCHIVED'
  isAiGenerated: boolean
  updatedAt?: string
  routingSummary?: ItineraryRoutingSummary | null
  isShared?: boolean
  shareToken?: string | null
  sharedAt?: string | null
}

export interface BackendItineraryPlan {
  itinerary: BackendItinerary
  stopovers: BackendStopover[]
  activities: BackendActivity[]
}

export interface BackendStopover {
  id: string
  itineraryId: string
  placeId: string | null
  customName: string | null
  customAddress: string | null
  latitude: number | null
  longitude: number | null
  stopOrder: number
  arrivalTime: string
  departureTime: string
  description: string | null
}

export interface BackendActivity {
  id: string
  stopoverId: string
  activityOrder: number
  name: string
  description: string | null
  startTime: string
  endTime: string
  estimatedCost: number | null
  currency: string
}

export interface BackendBooking {
  id: string
  hotelId: string
  hotelName?: string | null
  touristId: string
  bookingCode: string
  createdAt: string
  checkInDate: string
  checkOutDate: string
  adultCount: number
  childCount: number
  guestName: string
  guestEmail: string
  guestPhone: string
  specialRequests: string | null
  bookingStatus: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED'
  cancelledAt: string | null
  reservationExpiresAt: string
  totalAmount: number
  amount: number
  paymentStatus: 'PENDING' | 'PAYMENT_PENDING' | 'PAID' | 'FAILED' | 'EXPIRED'
  paymentCreatedAt: string | null
  paymentExpiresAt: string | null
  paidAt: string | null
  paymentTransactionId: string | null
  cancellationPolicySnapshot: CancellationPolicySnapshot | null
  cancellationAllowedNow: boolean
  cancellationUnavailableReason: string | null
  cancellationFeeAmountNow: number | null
  cancellationDescriptionSnapshot: string | null
  cancellationFeeAmount: number | null
  refundAmount: number | null
  refundStatus: 'NONE' | 'PENDING' | 'PROCESSING' | 'REFUNDED' | 'FAILED'
  paymentProvider?: ManagedBooking['paymentProvider']
  hasRefundDestination?: boolean
  refundRequestedAt: string | null
  refundProcessingAt: string | null
  refundAttempt: number
  refundFailureReason: string | null
  refundFailedAt: string | null
  refundedAt: string | null
  refundTransactionId: string | null
  roomItems: Array<{
    roomId: string
    roomNumberSnapshot: string
    roomTypeSnapshot: string
    maxOccupancySnapshot: number
    adultCount?: number | null
    maxAdultsSnapshot?: number | null
    maxChildrenSnapshot?: number | null
    adultAgeFromSnapshot?: number | null
    freeChildMaxAgeSnapshot?: number | null
    childSurchargePerNightSnapshot?: number | null
    childGuests?: Array<{ ageAtCheckIn: number; surchargePerNightSnapshot: number }>
    pricePerNight: number
    subtotal?: number
    numberOfNights: number
  }>
}

export type BackendBookingPage = ApiPage<BackendBooking>

export interface BackendUser {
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

export interface BackendMapPlacePoint {
  id: string
  name: string
  categoryCode: string | null
  categoryName: string | null
  latitude: number
  longitude: number
  address?: string | null
  city?: string | null
  description?: string | null
  averageRating?: number
  reviewCount?: number
  estimatedVisitDurationMinutes?: number | null
  primaryImageUrl?: string | null
  openingHours?: { display?: string } | null
  price?: BackendPlace['price']
}

export interface BackendMapPlacePage {
  data: BackendMapPlacePoint[]
  meta: MapPlacePage['meta']
}

export type FavoriteTargetType = 'PLACE' | 'HOTEL'
export type ApiFavorite = { targetType: FavoriteTargetType; targetId: string; createdAt: string }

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

export type PublicPlacePage<T> = ApiPage<T> & { searchMode?: 'semantic' | 'keyword' }

export interface PublicPlaceOptions {
  cities: string[]
  cityCounts?: Record<string, number>
  categories: PlaceCatalogOptions['categories']
  topics?: PlaceCatalogOptions['topics']
}

export type ExploreChatInput = {
  message: string
  mode?: 'search' | 'recommendation'
  city?: string
  categoryCode?: string
  conversationId?: string
  preferences?: string[]
}

export type PartnerHotelsApi = {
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

export type AdminHotelsApi = {
  adminHotels: (query: PartnerHotelQuery) => Promise<PartnerHotelPage>
  adminHotel: (hotelId: string) => Promise<PartnerHotel>
  adminHotelReviewHistory: (hotelId: string) => Promise<AdminHotelReviewHistory[]>
  reviewHotel: (hotelId: string, action: AdminHotelReviewCommand, reason?: string) => Promise<PartnerHotel>
}

export type PartnerRoomsApi = {
  amenities: (page?: number, limit?: number) => Promise<ApiPage<AmenityOption>>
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

export type HotelOwnersApi = {
  hotelOwners: (page: number, limit: number, search?: string) => Promise<HotelOwnerPage>
  hotelOwnerProfile: (userId: string) => Promise<HotelOwnerProfile>
  hotelOwnerBanks: () => Promise<BankOption[]>
  createHotelOwnerProfile: (profile: HotelOwnerProfile) => Promise<HotelOwnerProfile>
  updateHotelOwnerProfile: (userId: string, profile: Partial<HotelOwnerProfile>) => Promise<HotelOwnerProfile>
  deleteHotelOwnerProfile: (userId: string) => Promise<void>
  createAmenity: (input: Pick<AmenityOption, 'code' | 'name'>) => Promise<AmenityOption>
  updateAmenity: (id: string, input: Partial<Pick<AmenityOption, 'code' | 'name'>>) => Promise<AmenityOption>
  deleteAmenity: (id: string) => Promise<void>
  hotelAmenities: (hotelId: string, page?: number, limit?: number) => Promise<ApiPage<AmenityOption>>
  createHotelAmenity: (hotelId: string, input: Pick<AmenityOption, 'code' | 'name'>) => Promise<AmenityOption>
  updateHotelAmenity: (hotelId: string, id: string, input: Partial<Pick<AmenityOption, 'code' | 'name'>>) => Promise<AmenityOption>
  deleteHotelAmenity: (hotelId: string, id: string) => Promise<void>
}

export type PlaceManagementApi = {
  adminPlaces: (query?: { page?: number; limit?: number; search?: string; status?: 'ACTIVE' | 'INACTIVE' }) => Promise<ApiPage<PlaceAdminListItem>>
  adminPlace: (placeId: string) => Promise<AdminPlace>
  placeCatalogOptions: () => Promise<PlaceCatalogOptions>
  createPlace: (input: PlaceAdminRequest, image?: File) => Promise<AdminPlace>
  updatePlace: (placeId: string, input: PlaceAdminRequest, image?: File) => Promise<AdminPlace>
  deletePlace: (placeId: string) => Promise<void>
}

export type CancellationPoliciesApi = {
  cancellationPolicies: (hotelId: string, page?: number) => Promise<ApiPage<CancellationPolicy>>
  cancellationPolicySchedule: (hotelId: string) => Promise<CancellationPolicySchedule>
  createCancellationPolicy: (input: CancellationPolicyInput) => Promise<CancellationPolicy>
  updateCancellationPolicy: (id: string, input: Partial<CancellationPolicyInput>) => Promise<CancellationPolicy>
  deleteCancellationPolicy: (id: string) => Promise<void>
}

export type BookingsManagementApi = {
  platformSettings: () => Promise<PlatformSettingSection[]>
  savePlatformSettings: (section: string, revision: number, values: Record<string, PlatformSettingValue>) => Promise<PlatformSettingSection>
  publicMapSettings: () => Promise<{ mapboxToken: string | null }>
  bookingSettings: () => Promise<BookingSettings>
  saveBookingSettings: (commissionRate: number) => Promise<BookingSettings>
  automaticSettlementSchedule: () => Promise<AutomaticSettlementSchedule>
  saveAutomaticSettlementSchedule: (input: AutomaticSettlementScheduleInput) => Promise<AutomaticSettlementSchedule>
  previewAutomaticSettlementSchedule: (input: AutomaticSettlementCadence) => Promise<AutomaticSettlementPreview>
  managedBookings: (query: BookingListQuery) => Promise<ApiPage<ManagedBooking>>
  managedBooking: (bookingId: string) => Promise<ManagedBooking>
  completeManagedBooking: (bookingId: string) => Promise<ManagedBooking>
  refundManagedBooking: (bookingId: string, refundAmount: number, refundReason: string) => Promise<ManagedBooking>
  confirmManagedManualRefund: (bookingId: string, refundAmount: number, refundTransactionId: string) => Promise<ManagedBooking>
}

export type SettlementsApi = {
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

export type ReviewsApi = {
  reviewPage: (query: ReviewManagementQuery) => Promise<ApiPage<Review>>
  managedReview: (reviewId: string) => Promise<Review>
  publicReviewPage: (query: ReviewManagementQuery) => Promise<ApiPage<Review>>
  publicReviewSummary: (hotelId: string) => Promise<ReviewSummary>
  reviewSummary: (hotelId: string) => Promise<ReviewSummary>
  myBookingReview: (bookingId: string) => Promise<Review | null>
  reviewHistory: (reviewId: string) => Promise<ReviewModerationHistory[]>
  createBookingReview: (bookingId: string, stars: number, content: string) => Promise<Review>
  moderateManagedReview: (reviewId: string, action: ReviewModerationAction, reason?: string, note?: string) => Promise<Review>
}

export type ReportsApi = {
  reportSummary: (query: ReportQuery) => Promise<ReportSummary>
  reportTimeseries: (query: ReportQuery) => Promise<ReportTimeseries>
}

export type PublicPlacesApi = {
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

export type PlaceTaxonomiesApi = {
  placeCategories: () => Promise<PlaceTaxonomy[]>
  createPlaceCategory: (input: CreatePlaceTaxonomyInput) => Promise<PlaceTaxonomy>
  updatePlaceCategory: (id: string, input: UpdatePlaceTaxonomyInput) => Promise<PlaceTaxonomy>
  deletePlaceCategory: (id: string) => Promise<void>
  placeTopics: () => Promise<PlaceTaxonomy[]>
  createPlaceTopic: (input: CreatePlaceTaxonomyInput) => Promise<PlaceTaxonomy>
  updatePlaceTopic: (id: string, input: UpdatePlaceTaxonomyInput) => Promise<PlaceTaxonomy>
  deletePlaceTopic: (id: string) => Promise<void>
}

export type CoreApi = {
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
  exploreChat: (input: ExploreChatInput) => Promise<TravelChatResponse>
  exploreRecommendations: (input?: { query?: string; city?: string; categoryCode?: string; preferences?: string[]; excludePlaceIds?: string[] }, signal?: AbortSignal) => Promise<{ items: TravelRecommendation[]; personalized: boolean; source?: 'ai' | 'rating_fallback' }>
  recordRecommendationInteraction: (placeId: string, action: 'view' | 'favorite') => Promise<{ recorded: boolean }>
  calculateItineraryRoute: (input: RoutePreviewRequest) => Promise<ItineraryRoutingSummary>
  plan: (input: PlannerInput) => Promise<PlannerResult>
  saveItineraryPlan: (userId: string, input: SaveItineraryPlanInput) => Promise<Itinerary>
  savePlannedTrip: (userId: string, result: PlannerResult) => Promise<Itinerary>
  saveTrip: (userId: string, values: Itinerary) => Promise<Itinerary>
  deleteTrip: (userId: string, tripId: string) => Promise<void>
  duplicateTrip: (tripId: string, input?: { name?: string; startDate?: string }) => Promise<Itinerary>
  enableTripShare: (tripId: string, regenerate?: boolean) => Promise<ShareItineraryResult>
  disableTripShare: (tripId: string) => Promise<void>
  sharedItinerary: (shareToken: string, signal?: AbortSignal) => Promise<SharedItineraryView>
  cloneSharedItinerary: (shareToken: string, input?: { name?: string; startDate?: string }) => Promise<Itinerary>
  placeDistance: (placeId: string, lat: number, lng: number, profile?: 'driving' | 'walking' | 'cycling') => Promise<PlaceDistanceResult>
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
  notifications: (page?: number, limit?: number) => Promise<ApiPage<Notification> & { meta: ApiPage<Notification>['meta'] & { unreadCount: number } }>
  markNotificationRead: (notificationId: string) => Promise<Notification>
  markAllNotificationsRead: () => Promise<{ updated: number }>
  adminUsers: (query: AdminUserQuery) => Promise<AdminUserPage>
  adminUser: (userId: string) => Promise<AdminUser>
  createAdminUser: (input: CreateAdminUserInput) => Promise<AdminUser>
  updateAdminUser: (userId: string, input: UpdateAdminUserInput) => Promise<AdminUser>
  resetAdminUserPassword: (userId: string, newPassword: string) => Promise<void>
  deleteAdminUser: (userId: string) => Promise<void>
}

export type SmartTravelApi = CoreApi
  & PartnerHotelsApi
  & AdminHotelsApi
  & PartnerRoomsApi
  & HotelOwnersApi
  & PlaceManagementApi
  & CancellationPoliciesApi
  & BookingsManagementApi
  & SettlementsApi
  & ReviewsApi
  & ReportsApi
  & PublicPlacesApi
  & PlaceTaxonomiesApi
