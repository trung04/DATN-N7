import { useQuery } from '@tanstack/react-query'
import { api } from '@/services/api/client'
import { isMock, repo } from '@/services'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'
import type { Booking, Destination, Hotel, MapPlaceQuery, Payment, PreferenceOptions, Refund, RoomType, TouristBookingQuery, TravelPreference } from '@/types/domain'
import type { PublicPlacePage, PublicPlaceQuery } from '@/services/api/client'
import { fetchAllPages, type DataPage } from '@/lib/pagination'
import { loadMapPois } from '@/lib/mapbox-pois'

async function mockPublicPlaces(query: PublicPlaceQuery): Promise<PublicPlacePage<Destination>> {
  const catalog = await repo.publicData()
  const search = query.search?.toLocaleLowerCase('vi')
  const filtered = catalog.destinations.filter(place =>
    (!search || [place.name, place.city, place.region, place.description, ...place.tags].join(' ').toLocaleLowerCase('vi').includes(search))
    && (!query.city || place.city === query.city)
    && (!query.categoryCode || place.category === query.categoryCode),
  )
  const sorted = [...filtered].sort((left, right) => query.sortBy === 'averageRating'
    ? ((right.rating ?? 0) - (left.rating ?? 0))
    : left.name.localeCompare(right.name, 'vi'))
  const start = (query.page - 1) * query.limit
  return { data: sorted.slice(start, start + query.limit), meta: { page: query.page, limit: query.limit, total: sorted.length } }
}

export const useCatalog = () => useQuery({ queryKey: queryKeys.catalog, queryFn: repo.publicData })
export function usePublicPlaces(query: PublicPlaceQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.publicPlaces(query),
    queryFn: ({ signal }) => isMock ? mockPublicPlaces(query) : api.publicPlaces(query, signal),
    enabled,
    placeholderData: previous => previous,
  })
}
export function useExploreRecommendations(
  input: { query?: string; city?: string; categoryCode?: string; preferences?: string[]; excludePlaceIds?: string[] },
  enabled = true,
) {
  const userId = useSession(s => s.user?.id ?? 'guest')
  return useQuery({
    queryKey: queryKeys.exploreRecommendations(userId, input),
    queryFn: ({ signal }) => (isMock ? repo.exploreRecommendations(input) : api.exploreRecommendations(input, signal)),
    enabled,
    staleTime: 2 * 60 * 1000,
    retry: 1,
  })
}
export function usePublicPlaceOptions() {
  return useQuery({
    queryKey: queryKeys.publicPlaceOptions,
    queryFn: async ({ signal }) => {
      if (!isMock) return api.publicPlaceOptions(signal)
      const destinations = (await repo.publicData()).destinations
      const cityCounts: Record<string, number> = {}
      for (const place of destinations) {
        if (place.city) cityCounts[place.city] = (cityCounts[place.city] ?? 0) + 1
      }
      return {
        cities: [...new Set(destinations.map(place => place.city).filter(Boolean))].sort((left, right) => left.localeCompare(right, 'vi')),
        cityCounts,
        categories: [...new Set(destinations.map(place => place.category).filter(Boolean))].sort((left, right) => left.localeCompare(right, 'vi')).map(name => ({ code: name, name })),
        topics: [...new Set(destinations.flatMap(place => place.tags).filter(Boolean))].sort((left, right) => left.localeCompare(right, 'vi')).map(name => ({ code: name, name })),
      }
    },
    staleTime: 5 * 60 * 1000,
  })
}
export function usePublicPlace(placeId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.publicPlace(placeId),
    queryFn: async ({ signal }) => {
      if (!placeId) return null
      if (!isMock) return api.publicPlace(placeId, signal)
      return (await repo.publicData()).destinations.find(place => place.id === placeId) ?? null
    },
    enabled: Boolean(placeId),
  })
}
export function useSimilarPlaces(placeId: string | undefined, limit = 4) {
  return useQuery({
    queryKey: queryKeys.similarPlaces(placeId, limit),
    queryFn: async ({ signal }) => {
      if (!placeId) return []
      if (!isMock) return api.similarPlaces(placeId, limit, signal)
      const catalog = await repo.publicData()
      const current = catalog.destinations.find(place => place.id === placeId)
      if (!current) return []
      return catalog.destinations
        .filter(place => place.id !== placeId)
        .sort((left, right) => {
          const leftScore =
            left.tags.filter(tag => current.tags.includes(tag)).length * 3 +
            (left.city === current.city ? 2 : 0)
          const rightScore =
            right.tags.filter(tag => current.tags.includes(tag)).length * 3 +
            (right.city === current.city ? 2 : 0)
          return rightScore - leftScore
        })
        .slice(0, limit)
    },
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
    queryFn: async ({ signal }) => {
      if (!placeId || isMock) {
        return {
          total: 0,
          items: [],
          meta: { page: options?.page ?? 1, limit: options?.limit ?? 10, total: 0 },
          summary: {
            averageRating: 0,
            totalCount: 0,
            distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
          },
        }
      }
      return api.placeReviews(placeId, options, signal)
    },
    enabled: Boolean(placeId) && !isMock,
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
    enabled: !isMock && Boolean(query && mapboxToken),
    placeholderData: previous => previous,
    staleTime: 30_000,
  })
}
export function useFavorites() {
  const user = useSession(s => s.user)
  return useQuery({
    queryKey: queryKeys.favorites(user?.id),
    queryFn: async () => {
      if (!user) return []
      if (!isMock) return api.myFavorites()
      const [tourist, catalog] = await Promise.all([repo.touristData(user.id), repo.publicData()])
      return tourist.favorites.map(targetId => ({
        targetId,
        targetType: catalog.hotels.some(hotel => hotel.id === targetId) ? 'HOTEL' as const : 'PLACE' as const,
        createdAt: '',
      }))
    },
    enabled: user?.role === 'tourist',
  })
}
export function useMyItineraries() {
  const user = useSession(s => s.user)
  return useQuery({
    queryKey: queryKeys.myItineraries(user?.id),
    queryFn: async () => {
      if (!user) return { trips: [], stops: [], activities: [] }
      if (isMock) {
        const data = await repo.touristData(user.id)
        return { trips: data.trips, stops: data.stops.filter(stop => data.trips.some(trip => trip.id === stop.tripId)), activities: data.activities }
      }
      return api.myItineraries(user.id)
    },
    enabled: user?.role === 'tourist',
  })
}
export function useMyProfile() {
  const user = useSession(s => s.user)
  return useQuery({
    queryKey: queryKeys.myProfile(user?.id),
    queryFn: async () => {
      if (!user) return null
      if (isMock) return (await repo.touristData(user.id)).user ?? null
      return api.myProfile()
    },
    enabled: user?.role === 'tourist',
  })
}
export function useMyPreference() {
  const user = useSession(s => s.user)
  return useQuery({
    queryKey: queryKeys.myPreference(user?.id),
    queryFn: async (): Promise<{ preference: TravelPreference | null }> => {
      if (!user) return { preference: null }
      if (isMock) return { preference: (await repo.touristData(user.id)).preference ?? null }
      return { preference: await api.myPreference() }
    },
    enabled: user?.role === 'tourist',
  })
}
export function usePreferenceOptions() {
  const user = useSession(s => s.user)
  return useQuery({
    queryKey: queryKeys.preferenceOptions,
    queryFn: async (): Promise<PreferenceOptions> => {
      if (!isMock) return api.preferenceOptions()
      const destinations = (await repo.publicData()).destinations
      return {
        categories: [...new Set(destinations.map(place => place.category).filter(Boolean))]
          .sort((left, right) => left.localeCompare(right, 'vi'))
          .map(name => ({ code: name, name })),
        topics: [...new Set(destinations.flatMap(place => place.tags).filter(Boolean))]
          .sort((left, right) => left.localeCompare(right, 'vi'))
          .map(name => ({ code: name, name })),
      }
    },
    enabled: user?.role === 'tourist',
    staleTime: 5 * 60 * 1000,
  })
}
export function usePartnerData() {
  const user = useSession(s => s.user)
  return useQuery({ queryKey: queryKeys.partner.data(user?.id), queryFn: () => repo.partnerData(user?.id ?? ''), enabled: user?.role === 'partner' })
}
export const useAdminData = () => useQuery({ queryKey: queryKeys.admin.root, queryFn: repo.adminData })

export function useBookings() {
  const user = useSession(s => s.user)
  return useQuery({
    queryKey: queryKeys.touristBookings(user?.id),
    queryFn: async (): Promise<{ bookings: Booking[]; payments: Payment[]; refunds: Refund[] }> => {
      if (!user) return { bookings: [], payments: [], refunds: [] }
      if (!isMock) return api.touristBookings()
      const data = await repo.touristData(user.id)
      return { bookings: data.bookings, payments: data.payments, refunds: data.refunds }
    },
    enabled: user?.role === 'tourist',
  })
}

export function usePublicHotel(hotelId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.publicHotel(hotelId),
    queryFn: async ({ signal }) => {
      if (!hotelId) return null
      if (!isMock) return api.publicHotel(hotelId, signal)
      return (await repo.publicData()).hotels.find(hotel => hotel.id === hotelId) ?? null
    },
    enabled: Boolean(hotelId),
    staleTime: 5 * 60 * 1000,
  })
}

export function usePublicHotelRooms(hotelId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.publicHotelRooms(hotelId),
    queryFn: async ({ signal }) => {
      if (!hotelId) return []
      if (!isMock) return api.publicHotelRooms(hotelId, signal)
      return (await repo.publicData()).rooms.filter(room => room.hotelId === hotelId)
    },
    enabled: Boolean(hotelId),
    staleTime: 2 * 60 * 1000,
  })
}

export function usePublicAmenities() {
  return useQuery({
    queryKey: queryKeys.publicAmenities,
    queryFn: async () => {
      if (isMock) {
        const catalog = await repo.publicData()
        return [...new Set(catalog.hotels.flatMap(hotel => hotel.amenities))].sort((a, b) => a.localeCompare(b, 'vi'))
      }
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
      if (!isMock) {
        const page = await api.publicHotelsPage({ page: 1, limit, sortBy: 'createdAt', sortOrder: 'DESC' }, signal)
        return page.data
      }
      const catalog = await repo.publicData()
      return catalog.hotels.slice(0, limit).map(hotel => {
        const prices = catalog.rooms.filter(room => room.hotelId === hotel.id).map(room => room.basePrice)
        return prices.length ? { ...hotel, minPrice: Math.min(...prices) } : hotel
      })
    },
    staleTime: 2 * 60 * 1000,
  })
}

export function usePublicHotelSearchCatalog(enabled = true) {
  return useQuery({
    queryKey: queryKeys.publicHotelSearchCatalog,
    queryFn: async ({ signal }): Promise<Hotel[]> => {
      if (isMock) return (await repo.publicData()).hotels
      return fetchAllPages(page => api.publicHotelsPage(
        { page, limit: 100, sortBy: 'name', sortOrder: 'ASC', view: 'options' },
        signal,
      ))
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  })
}

export function usePublicHotelsCatalog(enabled = true) {
  return useQuery({
    queryKey: queryKeys.publicHotelsCatalog,
    queryFn: async ({ signal }): Promise<Hotel[]> => {
      if (isMock) return (await repo.publicData()).hotels
      return api.publicHotelsCatalog(signal)
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  })
}

export function usePublicRoomsCatalog(enabled = true) {
  return useQuery({
    queryKey: queryKeys.publicRoomsCatalog,
    queryFn: async ({ signal }): Promise<RoomType[]> => {
      if (isMock) return (await repo.publicData()).rooms
      return api.publicRoomsCatalog(signal)
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  })
}

export function useHydratedFavorites() {
  const user = useSession(s => s.user)
  const favoritesQuery = useFavorites()
  const items = favoritesQuery.data ?? []
  const placeIds = items.filter(favorite => favorite.targetType === 'PLACE').map(favorite => favorite.targetId)
  const hotelIds = items.filter(favorite => favorite.targetType === 'HOTEL').map(favorite => favorite.targetId)
  const signature = [...placeIds].sort().join(',') + '|' + [...hotelIds].sort().join(',')

  const hydratedQuery = useQuery({
    queryKey: queryKeys.hydratedFavorites(user?.id, signature),
    queryFn: async ({ signal }): Promise<{ destinations: Destination[]; hotels: Hotel[] }> => {
      if (!placeIds.length && !hotelIds.length) return { destinations: [], hotels: [] }
      if (isMock) {
        const catalog = await repo.publicData()
        const placeSet = new Set(placeIds)
        const hotelSet = new Set(hotelIds)
        return {
          destinations: catalog.destinations.filter(item => placeSet.has(item.id)),
          hotels: catalog.hotels
            .filter(item => hotelSet.has(item.id))
            .map(hotel => {
              const prices = catalog.rooms.filter(room => room.hotelId === hotel.id).map(room => room.basePrice)
              return prices.length ? { ...hotel, minPrice: Math.min(...prices) } : hotel
            }),
        }
      }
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
  const user = useSession(s => s.user)
  return useQuery({
    queryKey: queryKeys.touristBookingsPage(user?.id, query),
    queryFn: async ({ signal }): Promise<DataPage<Booking>> => {
      if (!user) return { data: [], meta: { page: query.page, limit: query.limit, total: 0 } }
      if (!isMock) return api.touristBookingsPage(query, signal)
      const [data, catalog] = await Promise.all([repo.touristData(user.id), repo.publicData()])
      const hotelNames = new Map(catalog.hotels.map(hotel => [hotel.id, hotel.name]))
      const roomNames = new Map(catalog.rooms.map(room => [room.id, room.name]))
      const q = query.search?.trim().toLowerCase() ?? ''
      const filtered = data.bookings
        .map(booking => ({
          ...booking,
          hotelName: booking.hotelName ?? hotelNames.get(booking.hotelId),
          roomTypes: booking.roomTypes ?? [...new Set((booking.roomIds ?? [booking.roomId]).map(id => roomNames.get(id)).filter((name): name is string => Boolean(name)))],
        }))
        .filter(booking =>
          (!q || (booking.bookingCode ?? booking.id).toLowerCase().includes(q) || booking.hotelName?.toLowerCase().includes(q))
          && (!query.status || booking.status === query.status),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      const start = (query.page - 1) * query.limit
      return {
        data: filtered.slice(start, start + query.limit),
        meta: { page: query.page, limit: query.limit, total: filtered.length },
      }
    },
    enabled: user?.role === 'tourist',
    placeholderData: previous => previous,
  })
}

export function useBooking(bookingId: string | undefined) {
  const user = useSession(s => s.user)
  return useQuery({
    queryKey: queryKeys.touristBooking(user?.id, bookingId),
    queryFn: async () => {
      if (!user || !bookingId) return null
      if (!isMock) return api.touristBooking(bookingId)
      const [data, catalog] = await Promise.all([repo.touristData(user.id), repo.publicData()])
      const booking = data.bookings.find(item => item.id === bookingId)
      if (!booking) return null
      const hotelName = booking.hotelName ?? catalog.hotels.find(h => h.id === booking.hotelId)?.name
      const roomNames = new Map(catalog.rooms.map(r => [r.id, r.name]))
      const bookedRooms = booking.bookedRooms ?? (booking.roomIds?.length ? booking.roomIds : Array.from({ length: booking.rooms }, () => booking.roomId))
        .map(roomId => ({ roomId, name: roomNames.get(roomId) ?? 'Phòng' }))
      return {
        booking: { ...booking, ...(hotelName ? { hotelName } : {}), bookedRooms },
        payment: [...data.payments.filter(item => item.bookingId === bookingId)].at(-1) ?? null,
        refund: data.refunds.find(item => item.bookingId === bookingId) ?? null,
        reviewed: data.reviews.some(item => item.bookingId === bookingId),
      }
    },
    enabled: user?.role === 'tourist' && Boolean(bookingId),
    refetchInterval: query => {
      const result = query.state.data
      if (result?.booking.status === 'PENDING_PAYMENT') return 5000
      return !isMock && (result?.refund?.status === 'PENDING' || result?.refund?.status === 'PROCESSING') ? 10000 : false
    },
  })
}
