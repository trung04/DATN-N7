import type { AdminUserQuery, MapPlaceQuery, PartnerHotelQuery, SettlementPreviewDetailsInput, TouristBookingQuery } from '@/types/domain'
import type { PublicPlaceQuery } from './api/client'

export const queryKeys = {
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
  favorites: (userId: string | undefined) => ['favorites', userId] as const,
  hydratedFavorites: (userId: string | undefined, signature: string) => ['favorites', userId, 'hydrated', signature] as const,
  publicAmenities: ['public-amenities'] as const,
  featuredHotels: (limit: number) => ['public-hotels', 'featured', limit] as const,
  publicHotelsCatalog: ['public-hotels', 'catalog'] as const,
  publicRoomsCatalog: ['public-rooms', 'catalog'] as const,
  publicHotelSearchCatalog: ['public-hotels', 'search-options'] as const,
  publicHotel: (hotelId: string | undefined) => ['public-hotel', hotelId] as const,
  publicHotelRooms: (hotelId: string | undefined) => ['public-hotel-rooms', hotelId] as const,
  publicReviewSummary: (hotelId: string | undefined) => ['public-review-summary', hotelId] as const,
  publicReviews: (hotelId: string, page: number, size: number) => ['public-reviews', hotelId, page, size] as const,
  roomAvailabilityRoot: ['room-availability'] as const,
  roomAvailability: (hotelIdOrScope: string | undefined, checkIn: string, checkOut: string) =>
    ['room-availability', hotelIdOrScope, checkIn, checkOut] as const,
  roomGuestPolicies: (scope: string | undefined, hotelIds?: readonly string[]) =>
    hotelIds ? (['room-guest-policies', scope, hotelIds] as const) : (['room-guest-policies', scope] as const),
  cancellationPolicySchedule: (hotelId: string | undefined) => ['cancellation-policy-schedule', hotelId] as const,
  myItineraries: (userId: string | undefined) => ['my-itineraries', userId] as const,
  myProfile: (userId: string | undefined) => ['my-profile', userId] as const,
  myPreference: (userId: string | undefined) => ['my-preference', userId] as const,
  preferenceOptions: ['preference-options'] as const,
  notifications: (userId: string | undefined) => ['notifications', userId] as const,
  notificationPage: (userId: string | undefined, page: number) => ['notifications', userId, page] as const,
  notificationPreview: (userId: string | undefined) => ['notifications', userId, 'preview'] as const,
  settlementBatches: ['settlement-batches'] as const,
  settlementPreviewDetails: (hotelId: string, input: SettlementPreviewDetailsInput) =>
    ['settlement-preview-details', hotelId, input] as const,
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
  managedReviewsRoot: ['managed-reviews'] as const,
  partner: {
    hotelsOverview: (page: number, size: number) => ['partner-hotels', 'overview', page, size] as const,
    hotelsPendingCount: ['partner-hotels', 'pending-count'] as const,
    roomsOverview: ['partner-managed-rooms', 'overview'] as const,
  },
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
  },
}
