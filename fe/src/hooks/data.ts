import { useQuery } from '@tanstack/react-query'
import { api, type PublicPlaceQuery } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'
import { loadMapPois } from '@/lib/mapbox-pois'
import { fetchAllPages, type DataPage } from '@/lib/pagination'
import type {
  Booking,
  Destination,
  Hotel,
  MapPlaceQuery,
  Payment,
  PreferenceOptions,
  Refund,
  RoomType,
  TouristBookingQuery,
  TravelPreference,
} from '@/types/domain'

export function usePublicPlaces(query: PublicPlaceQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.publicPlaces(query),
    queryFn: ({ signal }) => api.publicPlaces(query, signal),
    enabled,
    placeholderData: previous => previous,
  })
}

export function useExploreRecommendations(
  input: { query?: string; city?: string; categoryCode?: string; preferences?: string[]; excludePlaceIds?: string[] },
  enabled = true,
) {
  const userId = useSession(state => state.user?.id ?? 'guest')
  return useQuery({
    queryKey: queryKeys.exploreRecommendations(userId, input),
    queryFn: ({ signal }) => api.exploreRecommendations(input, signal),
    enabled,
    staleTime: 2 * 60 * 1000,
    retry: 1,
  })
}

export function usePublicPlaceOptions() {
  return useQuery({
    queryKey: queryKeys.publicPlaceOptions,
    queryFn: ({ signal }) => api.publicPlaceOptions(signal),
    staleTime: 5 * 60 * 1000,
  })
}

export function usePublicPlace(placeId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.publicPlace(placeId),
    queryFn: async ({ signal }) => (placeId ? api.publicPlace(placeId, signal) : null),
    enabled: Boolean(placeId),
  })
}

export function useSimilarPlaces(placeId: string | undefined, limit = 4) {
  return useQuery({
    queryKey: queryKeys.similarPlaces(placeId, limit),
    queryFn: async ({ signal }) => (placeId ? api.similarPlaces(placeId, limit, signal) : []),
    enabled: Boolean(placeId),
    staleTime: 5 * 60 * 1000,
  })
}

export function usePlaceReviews(
  placeId: string | undefined,
  options?: { page?: number; limit?: number; rating?: number },
) {
  return useQuery({
    queryKey: queryKeys.placeReviews(placeId, options),
    queryFn: ({ signal }) => api.placeReviews(placeId!, options, signal),
    enabled: Boolean(placeId),
    placeholderData: previous => previous,
    staleTime: 5 * 60 * 1000,
  })
}

export function useMapPois(query: MapPlaceQuery | null, mapboxToken: string | undefined) {
  return useQuery({
    queryKey: queryKeys.mapPois(query),
    queryFn: ({ signal }) => {
      if (!query || !mapboxToken) throw new Error('Map viewport and Mapbox token are required')
      return loadMapPois(query, mapboxToken, signal, () => api.mapPlaces(query, signal))
    },
    enabled: Boolean(query && mapboxToken),
    placeholderData: previous => previous,
    staleTime: 30_000,
  })
}

export function useFavorites() {
  const user = useSession(state => state.user)
  return useQuery({
    queryKey: queryKeys.favorites(user?.id),
    queryFn: () => (user ? api.myFavorites() : Promise.resolve([])),
    enabled: user?.role === 'tourist',
  })
}

export function useMyItineraries() {
  const user = useSession(state => state.user)
  return useQuery({
    queryKey: queryKeys.myItineraries(user?.id),
    queryFn: () => (user ? api.myItineraries(user.id) : Promise.resolve({ trips: [], stops: [], activities: [] })),
    enabled: user?.role === 'tourist',
  })
}

export function useMyProfile() {
  const user = useSession(state => state.user)
  return useQuery({
    queryKey: queryKeys.myProfile(user?.id),
    queryFn: () => (user ? api.myProfile() : Promise.resolve(null)),
    enabled: user?.role === 'tourist',
  })
}

export function useMyPreference() {
  const user = useSession(state => state.user)
  return useQuery({
    queryKey: queryKeys.myPreference(user?.id),
    queryFn: async (): Promise<{ preference: TravelPreference | null }> => (
      user ? { preference: await api.myPreference() } : { preference: null }
    ),
    enabled: user?.role === 'tourist',
  })
}

export function usePreferenceOptions() {
  const user = useSession(state => state.user)
  return useQuery({
    queryKey: queryKeys.preferenceOptions,
    queryFn: (): Promise<PreferenceOptions> => api.preferenceOptions(),
    enabled: user?.role === 'tourist',
    staleTime: 5 * 60 * 1000,
  })
}

export function useBookings() {
  const user = useSession(state => state.user)
  return useQuery({
    queryKey: queryKeys.touristBookings(user?.id),
    queryFn: async (): Promise<{ bookings: Booking[]; payments: Payment[]; refunds: Refund[] }> => (
      user ? api.touristBookings() : { bookings: [], payments: [], refunds: [] }
    ),
    enabled: user?.role === 'tourist',
  })
}

export function usePublicHotel(hotelId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.publicHotel(hotelId),
    queryFn: async ({ signal }) => (hotelId ? api.publicHotel(hotelId, signal) : null),
    enabled: Boolean(hotelId),
    staleTime: 5 * 60 * 1000,
  })
}

export function usePublicHotelRooms(hotelId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.publicHotelRooms(hotelId),
    queryFn: async ({ signal }) => (hotelId ? api.publicHotelRooms(hotelId, signal) : []),
    enabled: Boolean(hotelId),
    staleTime: 2 * 60 * 1000,
  })
}

export function usePublicAmenities() {
  return useQuery({
    queryKey: queryKeys.publicAmenities,
    queryFn: async () => {
      const page = await api.amenities(1, 100)
      return page.data.map(amenity => amenity.name).sort((a, b) => a.localeCompare(b, 'vi'))
    },
    staleTime: 10 * 60 * 1000,
  })
}

export function useFeaturedHotels(limit = 4) {
  return useQuery({
    queryKey: queryKeys.featuredHotels(limit),
    queryFn: async ({ signal }): Promise<Hotel[]> => {
      const page = await api.publicHotelsPage({ page: 1, limit, sortBy: 'createdAt', sortOrder: 'DESC' }, signal)
      return page.data
    },
    staleTime: 2 * 60 * 1000,
  })
}

export function usePublicHotelSearchCatalog(enabled = true) {
  return useQuery({
    queryKey: queryKeys.publicHotelSearchCatalog,
    queryFn: async ({ signal }): Promise<Hotel[]> =>
      fetchAllPages(page => api.publicHotelsPage(
        { page, limit: 100, sortBy: 'name', sortOrder: 'ASC', view: 'options' },
        signal,
      )),
    enabled,
    staleTime: 5 * 60 * 1000,
  })
}

export function usePublicHotelsCatalog(enabled = true) {
  return useQuery({
    queryKey: queryKeys.publicHotelsCatalog,
    queryFn: ({ signal }): Promise<Hotel[]> => api.publicHotelsCatalog(signal),
    enabled,
    staleTime: 5 * 60 * 1000,
  })
}

export function usePublicRoomsCatalog(enabled = true) {
  return useQuery({
    queryKey: queryKeys.publicRoomsCatalog,
    queryFn: ({ signal }): Promise<RoomType[]> => api.publicRoomsCatalog(signal),
    enabled,
    staleTime: 5 * 60 * 1000,
  })
}

export function useHydratedFavorites() {
  const user = useSession(state => state.user)
  const favoritesQuery = useFavorites()
  const items = favoritesQuery.data ?? []
  const placeIds = items.filter(favorite => favorite.targetType === 'PLACE').map(favorite => favorite.targetId)
  const hotelIds = items.filter(favorite => favorite.targetType === 'HOTEL').map(favorite => favorite.targetId)
  const signature = [...placeIds].sort().join(',') + '|' + [...hotelIds].sort().join(',')

  const hydratedQuery = useQuery({
    queryKey: queryKeys.hydratedFavorites(user?.id, signature),
    queryFn: async ({ signal }): Promise<{ destinations: Destination[]; hotels: Hotel[] }> => {
      if (!placeIds.length && !hotelIds.length) return { destinations: [], hotels: [] }
      const [destinations, hotels] = await Promise.all([
        placeIds.length ? api.publicPlacesByIds(placeIds, signal) : Promise.resolve([]),
        hotelIds.length ? api.publicHotelsByIds(hotelIds, signal) : Promise.resolve([]),
      ])
      return { destinations, hotels }
    },
    enabled: user?.role === 'tourist' && Boolean(favoritesQuery.data),
  })

  return {
    data: hydratedQuery.data,
    isLoading: favoritesQuery.isLoading || (Boolean(items.length) && hydratedQuery.isPending),
    error: favoritesQuery.error ?? hydratedQuery.error,
  }
}

export function useBookingsPage(query: TouristBookingQuery) {
  const user = useSession(state => state.user)
  return useQuery({
    queryKey: queryKeys.touristBookingsPage(user?.id, query),
    queryFn: ({ signal }): Promise<DataPage<Booking>> => (
      user
        ? api.touristBookingsPage(query, signal)
        : Promise.resolve({ data: [], meta: { page: query.page, limit: query.limit, total: 0 } })
    ),
    enabled: user?.role === 'tourist',
    placeholderData: previous => previous,
  })
}

export function useBooking(bookingId: string | undefined) {
  const user = useSession(state => state.user)
  return useQuery({
    queryKey: queryKeys.touristBooking(user?.id, bookingId),
    queryFn: () => (user && bookingId ? api.touristBooking(bookingId) : Promise.resolve(null)),
    enabled: user?.role === 'tourist' && Boolean(bookingId),
    refetchInterval: query => {
      const result = query.state.data
      if (result?.booking.status === 'PENDING_PAYMENT') return 5000
      return result?.refund?.status === 'PENDING' || result?.refund?.status === 'PROCESSING' ? 10000 : false
    },
  })
}
