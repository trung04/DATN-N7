import type {
  AdminUserQuery,
  AutomaticSettlementCadence,
  BookingListQuery,
  MapPlaceQuery,
  PartnerHotelQuery,
  ReportQuery,
  ReviewManagementQuery,
  SettlementPreviewDetailsInput,
  TouristBookingQuery,
} from '@/types/domain'
import type { PublicPlaceQuery } from './api/client'

export const queryKeys = {
  // Public catalog, places, maps & AI discovery
  publicPlaces: (query: PublicPlaceQuery) => ['public-places', query] as const,
  publicPlaceOptions: ['public-place-options'] as const,
  publicPlace: (placeId: string | undefined) => ['public-place', placeId] as const,
  similarPlaces: (placeId: string | undefined, limit = 4) => ['similar-places', placeId, limit] as const,
  placeReviews: (
    placeId: string | undefined,
    query?: { page?: number; limit?: number; rating?: number },
  ) =>
    query
      ? (['place-reviews', placeId, query.page ?? 1, query.limit ?? 10, query.rating ?? 0] as const)
      : (['place-reviews', placeId] as const),
  placeCategories: ['place-categories'] as const,
  placeTopics: ['place-topics'] as const,
  placeCatalogOptions: ['place-catalog-options'] as const,
  mapPois: (query: MapPlaceQuery | null) => ['map-pois', query] as const,
  exploreRecommendations: (
    userId: string,
    input: { query?: string; city?: string; categoryCode?: string; preferences?: string[]; excludePlaceIds?: string[] },
  ) => ['explore-recommendations', userId, {
    query: input.query ?? '',
    city: input.city ?? '',
    categoryCode: input.categoryCode ?? '',
    preferences: [...(input.preferences ?? [])],
    excludePlaceIds: [...(input.excludePlaceIds ?? [])].sort(),
  }] as const,

  // Tourist account, favorites, itineraries & notifications
  favorites: (userId: string | undefined) => ['favorites', userId] as const,
  hydratedFavorites: (userId: string | undefined, signature: string) => ['favorites', userId, 'hydrated', signature] as const,
  myItineraries: (userId: string | undefined) => ['my-itineraries', userId] as const,
  sharedItinerary: (shareToken: string | undefined) => ['shared-itinerary', shareToken] as const,
  myProfile: (userId: string | undefined) => ['my-profile', userId] as const,
  myPreference: (userId: string | undefined) => ['my-preference', userId] as const,
  preferenceOptions: ['preference-options'] as const,
  notifications: (userId: string | undefined) => ['notifications', userId] as const,
  notificationPage: (userId: string | undefined, page: number) => ['notifications', userId, page] as const,
  notificationPreview: (userId: string | undefined) => ['notifications', userId, 'preview'] as const,

  // Public hotels, rooms, availability & reviews
  publicAmenities: ['public-amenities'] as const,
  amenityOptions: ['amenity-options'] as const,
  featuredHotels: (limit: number) => ['public-hotels', 'featured', limit] as const,
  publicHotelsCatalog: ['public-hotels', 'catalog'] as const,
  publicRoomsCatalog: ['public-rooms', 'catalog'] as const,
  publicHotelSearchCatalog: ['public-hotels', 'search-options'] as const,
  publicHotel: (hotelId: string | undefined) => ['public-hotel', hotelId] as const,
  publicHotelRooms: (hotelId: string | undefined) => ['public-hotel-rooms', hotelId] as const,
  publicReviewSummary: (hotelId: string | undefined) => ['public-review-summary', hotelId] as const,
  publicReviews: (hotelId: string, page: number, size: number) => ['public-reviews', hotelId, page, size] as const,
  roomImages: (roomId: string, scope: 'managed' | 'public') => ['room-images', roomId, scope] as const,
  roomAvailabilityRoot: ['room-availability'] as const,
  roomAvailability: (hotelIdOrScope: string | undefined, checkIn: string, checkOut: string) =>
    ['room-availability', hotelIdOrScope, checkIn, checkOut] as const,
  roomGuestPolicies: (scope: string | undefined, hotelIds?: readonly string[]) =>
    hotelIds ? (['room-guest-policies', scope, hotelIds] as const) : (['room-guest-policies', scope] as const),
  cancellationPolicies: (hotelId: string) => ['cancellation-policies', hotelId] as const,
  cancellationPolicySchedule: (hotelId: string | undefined) => ['cancellation-policy-schedule', hotelId] as const,
  policyHotels: (isAdmin: boolean) => [isAdmin ? 'admin' : 'partner', 'policy-hotels'] as const,
  hotelOwnerBanks: ['hotel-owner-banks'] as const,

  // Tourist bookings
  touristBookingsRoot: ['tourist-bookings'] as const,
  touristBookings: (userId: string | undefined) => ['tourist-bookings', userId] as const,
  touristBookingsPage: (userId: string | undefined, query: TouristBookingQuery) =>
    ['tourist-bookings', userId, 'page', query] as const,
  touristBookingRoot: ['tourist-booking'] as const,
  touristBooking: (userId: string | undefined, bookingId: string | undefined) =>
    ['tourist-booking', userId, bookingId] as const,
  bookingCancellationPreview: (userId: string, bookingId: string) =>
    ['booking-cancellation-preview', userId, bookingId] as const,
  myBookingReview: (bookingId: string) => ['my-booking-review', bookingId] as const,

  // Shared management bookings, reviews & reports
  managedBookingsRoot: ['managed-bookings'] as const,
  managedBookings: (isAdmin: boolean, query: BookingListQuery) => ['managed-bookings', isAdmin, query] as const,
  managedBooking: (bookingId: string) => ['managed-booking', bookingId] as const,
  bookingHotels: (isAdmin: boolean) => [isAdmin ? 'admin' : 'partner', 'booking-hotels'] as const,
  managedReviewsRoot: ['managed-reviews'] as const,
  managedReviews: (isAdmin: boolean, query: ReviewManagementQuery) => ['managed-reviews', isAdmin, query] as const,
  managedReview: (reviewId: string) => ['managed-review', reviewId] as const,
  reviewHistory: (reviewId: string) => ['review-history', reviewId] as const,
  reviewSummary: (hotelId: string) => ['review-summary', hotelId] as const,
  reviewHotels: (isAdmin: boolean) => [isAdmin ? 'admin' : 'partner', 'review-hotels'] as const,
  reportHotels: (isAdmin: boolean) => [isAdmin ? 'admin' : 'partner', 'report-hotels'] as const,
  reportsSummary: (isAdmin: boolean, query: ReportQuery) => ['reports-summary', isAdmin, query] as const,
  reportsTimeseries: (isAdmin: boolean, query: ReportQuery) => ['reports-timeseries', isAdmin, query] as const,

  // Settlements
  settlementBatches: ['settlement-batches'] as const,
  settlementBatch: (id: string | undefined) => ['settlement-batch', id] as const,
  settlementPreviewDetails: (hotelId: string, input: SettlementPreviewDetailsInput) =>
    ['settlement-preview-details', hotelId, input] as const,
  partnerSettlementBatchesRoot: ['partner-settlement-batches'] as const,
  partnerSettlementBatches: (userId: string | undefined) => ['partner-settlement-batches', userId] as const,

  // Partner management
  partner: {
    hotelsAll: ['partner-hotels'] as const,
    hotels: (query: PartnerHotelQuery) => ['partner-hotels', query] as const,
    hotelsOverview: (page: number, size: number) => ['partner-hotels', 'overview', page, size] as const,
    hotelsPendingCount: ['partner-hotels', 'pending-count'] as const,
    hotelsRoomPicker: ['partner-hotels', 'room-picker'] as const,
    hotelsAmenityManager: ['partner-hotels', 'amenity-manager'] as const,
    hotel: (id: string | undefined) => ['partner-hotel', id] as const,
    hotelAmenitiesAll: (hotelId: string) => ['partner-hotel-amenities', hotelId] as const,
    hotelAmenities: (hotelId: string, page: number, size: number) =>
      ['partner-hotel-amenities', hotelId, page, size] as const,
    hotelAmenityOptions: (hotelId: string) => ['partner-hotel-amenity-options', hotelId] as const,
    roomsAll: ['partner-managed-rooms'] as const,
    roomsOverview: ['partner-managed-rooms', 'overview'] as const,
    roomsGrouping: (hotelId: string) => ['partner-managed-rooms', 'grouping', hotelId] as const,
    roomsList: (hotelId: string, roomType: string, search: string, page: number, size: number) =>
      ['partner-managed-rooms', 'list', hotelId, roomType, search, page, size] as const,
    room: (id: string | undefined) => ['partner-managed-room', id] as const,
  },

  // Admin management
  admin: {
    overviewUsers: ['admin-overview-users'] as const,
    overviewOwners: ['admin-overview-owners'] as const,
    overviewHotels: ['admin-overview-hotels'] as const,
    hotelsAll: ['admin-hotels'] as const,
    hotels: (query: PartnerHotelQuery) => ['admin-hotels', query] as const,
    hotel: (id: string) => ['admin-hotel', id] as const,
    hotelHistory: (id: string) => ['admin-hotel-history', id] as const,
    usersAll: ['admin-users'] as const,
    users: (query: AdminUserQuery) => ['admin-users', query] as const,
    user: (id: string) => ['admin-user', id] as const,
    hotelOwnersAll: ['admin-hotel-owners'] as const,
    hotelOwners: (page: number, size: number, search: string) => ['admin-hotel-owners', page, size, search] as const,
    hotelOwnerOptions: (search: string) => ['admin-hotel-owners', 'options', search] as const,
    hotelOwnerUsersAll: ['admin-hotel-owner-users'] as const,
    hotelOwnerUsers: (search: string) => ['admin-hotel-owner-users', search] as const,
    amenitiesAll: ['admin-amenities'] as const,
    amenities: (page: number, size: number) => ['admin-amenities', page, size] as const,
    placesAll: ['admin-places'] as const,
    places: (page: number, size: number, search: string, status: string | undefined) =>
      ['admin-places', page, size, search, status] as const,
    automaticSettlementActiveHotels: ['automatic-settlement-active-hotels'] as const,
    automaticSettlementPreview: (cadence: AutomaticSettlementCadence | undefined) =>
      ['automatic-settlement-preview', cadence] as const,
  },
}
