import { DomainError } from '@/lib/errors'
import { fetchAllPages } from '@/lib/pagination'
import type {
  AdminHotelReviewHistory,
  AdminPlace,
  AdminUser,
  AdminUserPage,
  AmenityOption,
  AutomaticSettlementPreview,
  AutomaticSettlementSchedule,
  BankOption,
  BookingInput,
  BookingSettings,
  CancellationPolicy,
  CancellationPolicySchedule,
  CancellationPreview,
  Destination,
  Hotel,
  HotelOwnerPage,
  HotelOwnerProfile,
  HotelRoomSummary,
  Itinerary,
  ItineraryRoutingSummary,
  ManagedBooking,
  ManagedRoom,
  ManagedRoomPage,
  PartnerHotel,
  PartnerHotelPage,
  PlaceAdminListItem,
  PlaceAdminRequest,
  PlaceCatalogOptions,
  PlaceTaxonomy,
  PlannerResult,
  PlatformSettingSection,
  PreferenceOptions,
  Refund,
  ReportSummary,
  ReportTimeseries,
  Review,
  ReviewModerationHistory,
  ReviewSummary,
  RoomGuestPolicy,
  RoomType,
  RoutePreviewRequest,
  SaveItineraryPlanInput,
  SettlementBatch,
  SettlementCreationResult,
  SettlementPreviewItem,
  SettlementPreviewRow,
  Stopover,
  TravelActivity,
  TravelChatResponse,
  TravelPreference,
  TravelRecommendation,
  TwoFactorRecoveryCodes,
  TwoFactorRequired,
  TwoFactorSetup,
  TwoFactorVerification,
  UserProfileInput,
} from '@/types/domain'
import { aiRequestTimeoutMs, apiAssetUrl, apiBaseURL as baseURL, request } from './http'
import {
  chunkIds,
  mapBackendBooking,
  mapBackendHotel,
  mapBackendPayment,
  mapBackendPlace,
  mapBackendRefund,
  mapBackendRoom,
  mapBackendUser,
  toBackendTime,
  toDateTimeInput,
} from './mappers'
import type {
  ApiFavorite,
  ApiPage,
  BackendActivity,
  BackendBooking,
  BackendBookingPage,
  BackendHotel,
  BackendItinerary,
  BackendItineraryPlan,
  BackendMapPlacePage,
  BackendPlace,
  BackendPlaceReviewsPage,
  BackendRoom,
  BackendStopover,
  BackendUser,
  FavoriteTargetType,
  PublicPlaceOptions,
  PublicPlacePage,
  PublicPlaceQuery,
  SmartTravelApi,
} from './types'

export { apiAssetUrl, mapBackendBooking, mapBackendUser }
export type {
  ApiFavorite,
  FavoriteTargetType,
  PublicPlaceOptions,
  PublicPlacePage,
  PublicPlaceQuery,
}

function writePlace(method: 'POST' | 'PATCH', url: string, input: PlaceAdminRequest, image?: File) {
  if (!image) return request<AdminPlace>({ method, url, data: input })
  const data = new FormData()
  data.append('data', JSON.stringify(input))
  data.append('file', image)
  return request<AdminPlace>({ method, url, data, headers: { 'Content-Type': undefined }, timeout: 60000 })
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
  const [allHotelRecords, allRoomRecords, allPlaceRecords] = await Promise.all([
    fetchAllPages(page => request<ApiPage<BackendHotel>>({
      method: 'GET', url: '/hotels', params: { page, limit: 100 },
    })),
    fetchAllPages(page => request<ApiPage<BackendRoom>>({
      method: 'GET', url: '/rooms', params: { page, limit: 100 },
    })),
    fetchAllPages(page => request<ApiPage<BackendPlace>>({
      method: 'GET', url: '/places', params: { page, limit: 100, sortBy: 'name', sortOrder: 'ASC' },
    })),
  ])
  const destinations: Destination[] = allPlaceRecords.map(mapBackendPlace)
  const rooms: RoomType[] = allRoomRecords.map(mapBackendRoom)
  const ratingPages = await Promise.all(
    chunkIds(allHotelRecords.map(hotel => hotel.id)).map(batch =>
      request<ReviewSummary[]>({
        method: 'GET', url: '/reviews/summaries', params: { hotelIds: batch.join(',') },
      }),
    ),
  )
  const ratings = new Map(ratingPages.flat().map(summary => [summary.hotelId, summary]))
  const hotels: Hotel[] = allHotelRecords.map(hotel =>
    mapBackendHotel(hotel, rooms.filter(room => room.hotelId === hotel.id), ratings.get(hotel.id)),
  )
  return {
    destinations,
    hotels,
    rooms,
    inventory: [],
    availability: [],
    restaurants: [],
    reviews: [],
    categories: [],
    services: [],
  }
}

async function loadMyItineraries(userId: string) {
  const itineraries = await fetchAllPages(page => request<ApiPage<BackendItinerary>>({
    method: 'GET', url: '/itineraries',
    params: { page, limit: 100, sortBy: 'updatedAt', sortOrder: 'DESC' },
  }))
  const stopPages = await Promise.all(itineraries.map(itinerary => fetchAllPages(page => request<ApiPage<BackendStopover>>({
    method: 'GET', url: '/itineraries/' + itinerary.id + '/stopovers',
    params: { page, limit: 100, sortBy: 'stopOrder', sortOrder: 'ASC' },
  }))))
  const backendStops = stopPages.flat()
  const placeIds = [...new Set(backendStops.flatMap(stop => stop.placeId ? [stop.placeId] : []))]
  const places = await Promise.all(placeIds.map(id => request<BackendPlace>({ method: 'GET', url: '/places/' + id })))
  const placeById = new Map(places.map(place => [place.id, place]))
  const activityPages = await Promise.all(backendStops.map(stop => fetchAllPages(page => request<ApiPage<BackendActivity>>({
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
    isShared: Boolean(itinerary.isShared),
    shareToken: itinerary.shareToken ?? null,
    sharedAt: itinerary.sharedAt ?? null,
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

export const api: SmartTravelApi = {
  // Public places & maps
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
  publicPlace: (placeId, signal) =>
    request<BackendPlace>({ method: 'GET', url: '/places/' + placeId, signal }).then(mapBackendPlace),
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

  // Auth & security
  verifyTwoFactor: code =>
    request<BackendUser & { returnTo: string }>({ method: 'POST', url: '/auth/2fa/verify', data: { code } })
      .then(result => ({ user: mapBackendUser(result), returnTo: result.returnTo } satisfies TwoFactorVerification)),
  setupTwoFactor: () => request<TwoFactorSetup>({ method: 'POST', url: '/auth/2fa/setup' }),
  confirmTwoFactor: code => request<TwoFactorRecoveryCodes>({ method: 'POST', url: '/auth/2fa/confirm', data: { code } }),
  regenerateTwoFactorRecoveryCodes: code => request<TwoFactorRecoveryCodes>({ method: 'POST', url: '/auth/2fa/recovery-codes', data: { code } }),
  disableTwoFactor: code => request<void>({ method: 'POST', url: '/auth/2fa/disable', data: { code } }),
  currentUser: () => request<BackendUser>({ method: 'GET', url: '/auth/me' }).then(mapBackendUser),
  login: (username, password) =>
    request<BackendUser | TwoFactorRequired>({ method: 'POST', url: '/auth/login', data: { username, password } })
      .then(result => ('requiresTwoFactor' in result ? result : mapBackendUser(result))),
  logout: () => request<void>({ method: 'POST', url: '/auth/logout' }),
  register: (name, username, email, password) =>
    request({ method: 'POST', url: '/auth/register', data: { displayName: name, username, email, password } }),
  registerHotelOwner: (name, username, email, password) =>
    request({ method: 'POST', url: '/auth/hotel-owners/register', data: { displayName: name, username, email, password } }),
  verifyOtp: (email, otp) => request<BackendUser>({ method: 'POST', url: '/auth/verify-otp/session', data: { email, otp } }).then(mapBackendUser),
  requestOtp: email => request({ method: 'POST', url: '/auth/forgot-password', data: { email } }),
  resendOtp: email => request({ method: 'POST', url: '/auth/resend-otp', data: { email } }),
  resetPassword: (email, password, otp) => request({ method: 'POST', url: '/auth/reset-password', data: { email, password, otp } }),

  // User profile, preferences & favorites
  preferenceOptions: () => request<PreferenceOptions>({ method: 'GET', url: '/users/me/preference-options' }),
  publicData: publicCatalog,
  myProfile: () => request<BackendUser>({ method: 'GET', url: '/users/me' }).then(mapBackendUser),
  saveProfile: (_userId, values: UserProfileInput) =>
    request<BackendUser>({
      method: 'PATCH',
      url: '/users/me',
      data: { displayName: values.name, phoneNumber: values.phone ?? null, dateOfBirth: values.dateOfBirth ?? null, gender: values.gender ?? null },
    }).then(mapBackendUser),
  requestDeletion: (userId, password) => request({ method: 'POST', url: '/users/' + userId + '/deletion-request', data: { password } }),
  myPreference: () => request<TravelPreference | null>({ method: 'GET', url: '/users/me/preferences' }),
  savePreference: (_userId, preference) => request<TravelPreference>({ method: 'PUT', url: '/users/me/preferences', data: preference }),
  clearPreference: _userId => request<void>({ method: 'DELETE', url: '/users/me/preferences' }),
  myFavorites: () => request<ApiFavorite[]>({ method: 'GET', url: '/users/me/favorites' }),
  toggleFavorite: async (_userId, id) => {
    const targetType: FavoriteTargetType = await request<BackendHotel>({ method: 'GET', url: '/hotels/' + id })
      .then(() => 'HOTEL' as const, () => 'PLACE' as const)
    await request<{ saved: boolean }>({ method: 'POST', url: '/users/me/favorites/toggle', data: { targetType, targetId: id } })
    return (await request<ApiFavorite[]>({ method: 'GET', url: '/users/me/favorites' })).map(favorite => favorite.targetId)
  },
  toggleMyFavorite: (targetType, targetId) => request<{ saved: boolean }>({ method: 'POST', url: '/users/me/favorites/toggle', data: { targetType, targetId } }),

  // Admin places & users
  adminPlaces: query => request<ApiPage<PlaceAdminListItem>>({ method: 'GET', url: '/places', params: { page: 1, limit: 100, sortBy: 'name', sortOrder: 'ASC', ...query } }),
  adminPlace: placeId => request<AdminPlace>({ method: 'GET', url: '/places/' + placeId }),
  placeCatalogOptions: () => request<PlaceCatalogOptions>({ method: 'GET', url: '/places/options' }),
  createPlace: (input, image) => writePlace('POST', '/places', input, image),
  updatePlace: (placeId, input, image) => writePlace('PATCH', '/places/' + placeId, input, image),
  deletePlace: placeId => request<void>({ method: 'DELETE', url: '/places/' + placeId }),
  adminUsers: query => request<AdminUserPage>({ method: 'GET', url: '/users', params: query }),
  adminUser: userId => request<AdminUser>({ method: 'GET', url: '/users/' + userId }),
  createAdminUser: input => request<AdminUser>({ method: 'POST', url: '/users', data: input }),
  updateAdminUser: (userId, input) => request<AdminUser>({ method: 'PATCH', url: '/users/' + userId, data: input }),
  resetAdminUserPassword: (userId, newPassword) => request<void>({ method: 'PUT', url: '/users/' + userId + '/password', data: { newPassword } }),
  deleteAdminUser: userId => request<void>({ method: 'DELETE', url: '/users/' + userId }),

  // Hotels, documents & media
  myHotels: query => request<PartnerHotelPage>({ method: 'GET', url: '/hotels/mine', params: query }),
  searchHotelLocations: (query, signal) => request({ method: 'GET', url: '/hotels/location-search', params: { q: query }, signal }),
  myHotel: hotelId => request<PartnerHotel>({ method: 'GET', url: '/hotels/mine/' + hotelId }),
  createHotel: input => request<PartnerHotel>({ method: 'POST', url: '/hotels', data: input }),
  updateHotel: (hotelId, input) => request<PartnerHotel>({ method: 'PATCH', url: '/hotels/' + hotelId, data: input }),
  uploadHotelDocument: (hotelId, input, files, documentId) => {
    const data = new FormData()
    data.append('documentType', input.documentType)
    data.append('documentNumber', input.documentNumber)
    if (input.issuedAt) data.append('issuedAt', input.issuedAt)
    if (input.expiresAt) data.append('expiresAt', input.expiresAt)
    files.forEach(file => data.append('files', file))
    return request<PartnerHotel['documents'][number]>({ method: documentId ? 'PATCH' : 'POST', url: '/hotels/' + hotelId + '/documents/' + (documentId ? documentId + '/upload' : 'upload'), data, headers: { 'Content-Type': undefined }, timeout: 60000 })
  },
  addHotelDocument: (hotelId, input) => request<PartnerHotel['documents'][number]>({ method: 'POST', url: '/hotels/' + hotelId + '/documents', data: input }),
  deleteHotelDocument: (hotelId, documentId) => request<void>({ method: 'DELETE', url: '/hotels/' + hotelId + '/documents/' + documentId }),
  uploadHotelImage: (hotelId, file) => {
    const data = new FormData()
    data.append('file', file)
    return request<PartnerHotel['images'][number]>({ method: 'POST', url: '/hotels/' + hotelId + '/images', data, headers: { 'Content-Type': undefined }, timeout: 60000 })
  },
  deleteHotelImage: (hotelId, imageId) => request<void>({ method: 'DELETE', url: '/hotels/' + hotelId + '/images/' + imageId }),
  primaryHotelImage: (hotelId, imageId) => request({ method: 'PATCH', url: '/hotels/' + hotelId + '/images/' + imageId + '/primary' }),
  roomImages: (roomId, managed = false) => request({ method: 'GET', url: '/rooms/' + (managed ? 'mine/' : '') + roomId + '/images' }),
  uploadRoomImage: (roomId, file) => {
    const data = new FormData()
    data.append('file', file)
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
  submitHotel: hotelId => request<PartnerHotel>({ method: 'PUT', url: '/hotels/' + hotelId + '/submit' }),
  adminHotels: query => request<PartnerHotelPage>({ method: 'GET', url: '/admin/hotels', params: query }),
  adminHotel: hotelId => request<PartnerHotel>({ method: 'GET', url: '/admin/hotels/' + hotelId }),
  adminHotelReviewHistory: hotelId => request<AdminHotelReviewHistory[]>({ method: 'GET', url: '/admin/hotels/' + hotelId + '/review-history' }),
  reviewHotel: (hotelId, action, reason) => request<PartnerHotel>({ method: 'PATCH', url: '/admin/hotels/' + hotelId + '/status', data: { action, ...(reason ? { reason } : {}) } }),

  // Rooms, amenities & hotel owners
  amenities: (page, limit = 100) => request<ApiPage<AmenityOption>>({ method: 'GET', url: '/amenities', params: { page, limit, sortBy: 'name', sortOrder: 'ASC' } }),
  roomGuestPolicies: hotelId => request<RoomGuestPolicy[]>({ method: 'GET', url: '/rooms/guest-policies', params: Array.isArray(hotelId) ? { hotelIds: hotelId.join(',') } : { hotelId } }),
  saveRoomGuestPolicy: input => request<RoomGuestPolicy>({ method: 'PUT', url: '/rooms/guest-policies', data: input }),
  managedRoomPage: query => request<ManagedRoomPage>({ method: 'GET', url: '/rooms/mine', params: { ...query, sortBy: 'roomNumber', sortOrder: 'ASC' } }),
  managedRooms: hotelId => request<ManagedRoomPage>({ method: 'GET', url: '/rooms', params: { page: 1, limit: 100, hotelId, sortBy: 'roomNumber', sortOrder: 'ASC' } }),
  managedRoom: roomId => request<ManagedRoom>({ method: 'GET', url: '/rooms/' + roomId }),
  createManagedRoom: input => request<ManagedRoom>({ method: 'POST', url: '/rooms', data: input }),
  createManagedRoomBatch: input => request<ManagedRoom[]>({ method: 'POST', url: '/rooms/batches', data: input }),
  copyManagedRooms: (roomId, input) => request<ManagedRoom[]>({ method: 'POST', url: `/rooms/${roomId}/copies`, data: input }),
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
  hotelAmenities: (hotelId, page = 1, limit = 100) => request<ApiPage<AmenityOption>>({ method: 'GET', url: '/hotels/' + hotelId + '/amenities', params: { page, limit, sortBy: 'name', sortOrder: 'ASC' } }),
  createHotelAmenity: (hotelId, input) => request<AmenityOption>({ method: 'POST', url: '/hotels/' + hotelId + '/amenities', data: input }),
  updateHotelAmenity: (hotelId, id, input) => request<AmenityOption>({ method: 'PATCH', url: '/hotels/' + hotelId + '/amenities/' + id, data: input }),
  deleteHotelAmenity: (hotelId, id) => request<void>({ method: 'DELETE', url: '/hotels/' + hotelId + '/amenities/' + id }),

  // Cancellation policies, bookings & reviews
  cancellationPolicies: (hotelId, page = 1) => request<ApiPage<CancellationPolicy>>({ method: 'GET', url: '/cancellation-policies', params: { page, limit: 100, hotelId, sortBy: 'name', sortOrder: 'ASC' } }),
  cancellationPolicySchedule: hotelId => request<CancellationPolicySchedule>({ method: 'GET', url: '/cancellation-policies/schedule/' + hotelId }),
  createCancellationPolicy: input => request<CancellationPolicy>({ method: 'POST', url: '/cancellation-policies', data: input }),
  updateCancellationPolicy: (id, input) => request<CancellationPolicy>({ method: 'PATCH', url: '/cancellation-policies/' + id, data: input }),
  deleteCancellationPolicy: id => request<void>({ method: 'DELETE', url: '/cancellation-policies/' + id }),
  managedBookings: query => request<ApiPage<ManagedBooking>>({ method: 'GET', url: '/bookings', params: query }),
  managedBooking: bookingId => request<ManagedBooking>({ method: 'GET', url: '/bookings/' + bookingId }),
  completeManagedBooking: bookingId => request<ManagedBooking>({ method: 'PUT', url: '/bookings/' + bookingId + '/complete' }),
  refundManagedBooking: (bookingId, refundAmount, refundReason) => request<ManagedBooking>({ method: 'PUT', url: '/bookings/' + bookingId + '/refund', data: { refundAmount, refundReason } }),
  confirmManagedManualRefund: (bookingId, refundAmount, refundTransactionId) => request<ManagedBooking>({ method: 'PUT', url: '/bookings/' + bookingId + '/refund/manual-completion', data: { refundAmount, refundTransactionId } }),
  reviewPage: query => request<ApiPage<Review>>({ method: 'GET', url: '/reviews', params: query }),
  managedReview: reviewId => request<Review>({ method: 'GET', url: '/reviews/' + reviewId }),
  publicReviewPage: query => request<ApiPage<Review>>({ method: 'GET', url: '/reviews/public', params: query }),
  publicReviewSummary: hotelId => request<ReviewSummary>({ method: 'GET', url: '/reviews/summary', params: { hotelId } }),
  reviewSummary: hotelId => request<ReviewSummary>({ method: 'GET', url: '/reviews/summary/management', params: { hotelId } }),
  myBookingReview: bookingId => request<Review | null>({ method: 'GET', url: '/bookings/' + bookingId + '/reviews/mine' }),
  reviewHistory: reviewId => request<ReviewModerationHistory[]>({ method: 'GET', url: '/reviews/' + reviewId + '/history' }),
  createBookingReview: (bookingId, stars, content) => request<Review>({ method: 'POST', url: '/bookings/' + bookingId + '/reviews', data: { stars, content } }),
  moderateManagedReview: (reviewId, action, reason, note) => request<Review>({ method: 'PATCH', url: '/reviews/' + reviewId + '/moderation', data: { action, ...(reason ? { reason } : {}), ...(note ? { note } : {}) } }),
  reportSummary: query => request<ReportSummary>({ method: 'GET', url: '/reports/summary', params: query }),
  reportTimeseries: query => request<ReportTimeseries>({ method: 'GET', url: '/reports/timeseries', params: query }),

  // AI & itineraries
  myItineraries: loadMyItineraries,
  recommend: (query, options) => request({ method: 'POST', url: '/ai/recommendations', data: { query, usePreferences: Boolean(options?.usePreferences) }, timeout: aiRequestTimeoutMs }),
  // API post/ai/chat gửi đến backend NestJs 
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
            stops: response.result.preview.stops.map(stop => ({ ...stop, start: normalizeLocal(stop.start), end: normalizeLocal(stop.end) })),
            activities: response.result.preview.activities.map(activity => ({ ...activity, start: normalizeLocal(activity.start), end: normalizeLocal(activity.end) })),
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
  recordRecommendationInteraction: (placeId, action) => request<{ recorded: boolean }>({ method: 'POST', url: '/ai/recommendation-interactions', data: { placeId, action } }),
  calculateItineraryRoute: (input: RoutePreviewRequest) => request<ItineraryRoutingSummary>({ method: 'POST', url: '/itineraries/route-preview', data: input, timeout: 30000 }),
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
        .map((activity, activityIndex) => ({
          activityOrder: activityIndex + 1,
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
  duplicateTrip: async (tripId, input) => {
    const saved = await request<BackendItineraryPlan>({
      method: 'POST',
      url: '/itineraries/' + encodeURIComponent(tripId) + '/duplicate',
      data: input ?? {},
    })
    return {
      id: saved.itinerary.id,
      userId: saved.itinerary.touristUserId,
      name: saved.itinerary.name,
      city: saved.itinerary.destinationCity,
      startDate: saved.itinerary.startDate,
      endDate: saved.itinerary.endDate,
      adults: saved.itinerary.adultCount,
      children: saved.itinerary.childCount,
      budget: saved.itinerary.budget ?? 0,
      note: saved.itinerary.description ?? '',
      status: saved.itinerary.status,
      source: saved.itinerary.isAiGenerated ? 'demo-planner' : 'manual',
      updatedAt: saved.itinerary.updatedAt,
      routingSummary: saved.itinerary.routingSummary ?? null,
      isShared: Boolean(saved.itinerary.isShared),
      shareToken: saved.itinerary.shareToken ?? null,
      sharedAt: saved.itinerary.sharedAt ?? null,
    }
  },
  enableTripShare: (tripId, regenerate = false) =>
    request({
      method: 'POST',
      url: '/itineraries/' + encodeURIComponent(tripId) + '/share',
      data: { regenerate },
    }),
  disableTripShare: (tripId) =>
    request<void>({
      method: 'DELETE',
      url: '/itineraries/' + encodeURIComponent(tripId) + '/share',
    }),
  sharedItinerary: (shareToken, signal) =>
    request({
      method: 'GET',
      url: '/shared/itineraries/' + encodeURIComponent(shareToken),
      signal,
    }),
  cloneSharedItinerary: async (shareToken, input) => {
    const saved = await request<BackendItineraryPlan>({
      method: 'POST',
      url: '/shared/itineraries/' + encodeURIComponent(shareToken) + '/clone',
      data: input ?? {},
    })
    return {
      id: saved.itinerary.id,
      userId: saved.itinerary.touristUserId,
      name: saved.itinerary.name,
      city: saved.itinerary.destinationCity,
      startDate: saved.itinerary.startDate,
      endDate: saved.itinerary.endDate,
      adults: saved.itinerary.adultCount,
      children: saved.itinerary.childCount,
      budget: saved.itinerary.budget ?? 0,
      note: saved.itinerary.description ?? '',
      status: saved.itinerary.status,
      source: saved.itinerary.isAiGenerated ? 'demo-planner' : 'manual',
      updatedAt: saved.itinerary.updatedAt,
      routingSummary: saved.itinerary.routingSummary ?? null,
      isShared: Boolean(saved.itinerary.isShared),
      shareToken: saved.itinerary.shareToken ?? null,
      sharedAt: saved.itinerary.sharedAt ?? null,
    }
  },
  placeDistance: (placeId, lat, lng, profile = 'driving') =>
    request({
      method: 'GET',
      url: '/places/' + encodeURIComponent(placeId) + '/distance',
      params: { lat, lng, profile },
    }),
  saveStop: async (_userId, stop) => {
    if (!stop.placeId && (!stop.name.trim() || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lng))) {
      throw new DomainError('STOP_LOCATION_REQUIRED', 'Điểm dừng tùy chỉnh cần tên và vị trí trên bản đồ.')
    }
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

  // Public hotels, notifications & tourist bookings
  searchRoomAvailability: query => request({ method: 'GET', url: '/bookings/availability', params: query }),
  notifications: (page = 1, limit = 20) => request({ method: 'GET', url: '/notifications', params: { page, limit } }),
  markNotificationRead: notificationId => request({ method: 'PATCH', url: '/notifications/' + notificationId + '/read' }),
  markAllNotificationsRead: () => request({ method: 'PATCH', url: '/notifications/read-all' }),
  publicHotel: (hotelId, signal) => request<BackendHotel>({ method: 'GET', url: '/hotels/' + hotelId, signal }).then(hotel => mapBackendHotel(hotel)),
  publicHotelsPage: async (query, signal) => {
    const page = await request<ApiPage<BackendHotel>>({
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
    const hotels = await fetchAllPages(page => request<ApiPage<BackendHotel>>({
      method: 'GET', url: '/hotels', params: { page, limit: 100 }, signal,
    }))
    return hydrateHotelCards(hotels, signal)
  },
  publicRoomsCatalog: async signal => {
    const rooms = await fetchAllPages(page => request<ApiPage<BackendRoom>>({
      method: 'GET', url: '/rooms', params: { page, limit: 100 }, signal,
    }))
    return rooms.map(mapBackendRoom)
  },
  publicHotelRooms: async (hotelId, signal) => {
    const rooms = await fetchAllPages(page => request<ApiPage<BackendRoom>>({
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
  previewBookingCancellation: (_userId, bookingId) => request<CancellationPreview>({ method: 'GET', url: '/bookings/' + bookingId + '/cancellation-preview' }),
  cancelBooking: (_userId, bookingId, previewVersion) => request<BackendBooking>({ method: 'POST', url: '/bookings/' + bookingId + '/cancel', data: { previewVersion } }).then(mapBackendBooking),
  addReview: (_userId, bookingId, stars, content) => request({ method: 'POST', url: '/bookings/' + bookingId + '/reviews', data: { stars, content } }),

  // Settings & settlements
  bookingSettings: () => request<BookingSettings>({ method: 'GET', url: '/admin/settings/bookings' }),
  platformSettings: () => request<PlatformSettingSection[]>({ method: 'GET', url: '/admin/settings/integrations' }),
  savePlatformSettings: (section, revision, values) => request<PlatformSettingSection>({ method: 'PUT', url: '/admin/settings/integrations/' + encodeURIComponent(section), data: { revision, values } }),
  publicMapSettings: () => request<{ mapboxToken: string | null }>({ method: 'GET', url: '/public-settings/map' }),
  saveBookingSettings: commissionRate => request<BookingSettings>({ method: 'PUT', url: '/admin/settings/bookings', data: { commissionRate } }),
  automaticSettlementSchedule: () => request<AutomaticSettlementSchedule>({ method: 'GET', url: '/admin/settings/automatic-settlements' }),
  saveAutomaticSettlementSchedule: input => request<AutomaticSettlementSchedule>({ method: 'PUT', url: '/admin/settings/automatic-settlements', data: input }),
  previewAutomaticSettlementSchedule: input => request<AutomaticSettlementPreview>({ method: 'POST', url: '/admin/settings/automatic-settlements/preview', data: input }),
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
