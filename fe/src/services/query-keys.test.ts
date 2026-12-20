import { describe, expect, it } from 'vitest'
import { queryKeys } from './query-keys'

describe('queryKeys', () => {
  it('isolates recommendation results by category and excluded places', () => {
    const base = { city: 'Đà Nẵng', preferences: ['biển'] }
    expect(queryKeys.exploreRecommendations('u1', { ...base, categoryCode: 'HOTEL' }))
      .not.toEqual(queryKeys.exploreRecommendations('u1', { ...base, categoryCode: 'RESTAURANT' }))
    expect(queryKeys.exploreRecommendations('u1', base))
      .not.toEqual(queryKeys.exploreRecommendations('u1', { ...base, excludePlaceIds: ['p1'] }))
  })

  it('maintains stable prefix hierarchy for cache invalidation', () => {
    expect(queryKeys.admin.hotels({ page: 1, limit: 10, sortBy: 'createdAt', sortOrder: 'DESC' })[0])
      .toBe(queryKeys.admin.hotelsAll[0])
    expect(queryKeys.admin.users({ page: 1, limit: 10, sortBy: 'createdAt', sortOrder: 'DESC' })[0])
      .toBe(queryKeys.admin.usersAll[0])
    expect(queryKeys.favorites('u-1')).toEqual(['favorites', 'u-1'])
    expect(queryKeys.myProfile('u-1')).toEqual(['my-profile', 'u-1'])
    expect(queryKeys.roomAvailability('h-1', '2026-01-01', '2026-01-02')[0]).toBe(queryKeys.roomAvailabilityRoot[0])
    expect(queryKeys.touristBooking('u-1', 'b-1')[0]).toBe(queryKeys.touristBookingRoot[0])
    expect(queryKeys.touristBookings('u-1')[0]).toBe(queryKeys.touristBookingsRoot[0])
    expect(queryKeys.notificationPage('u-1', 2)[0]).toBe(queryKeys.notifications('u-1')[0])
    expect(queryKeys.partner.roomsList('h-1', 'Deluxe', '', 1, 10)[0]).toBe(queryKeys.partner.roomsAll[0])
    expect(queryKeys.partner.hotelAmenities('h-1', 1, 10).slice(0, 2)).toEqual(queryKeys.partner.hotelAmenitiesAll('h-1'))
    expect(queryKeys.managedBookings(false, { page: 1, limit: 10, sortBy: 'createdAt', sortOrder: 'DESC' })[0])
      .toBe(queryKeys.managedBookingsRoot[0])
    expect(queryKeys.managedReviews(true, { page: 1, limit: 10, sortBy: 'createdAt', sortOrder: 'DESC' })[0])
      .toBe(queryKeys.managedReviewsRoot[0])
    expect(queryKeys.admin.hotelOwners(1, 10, '')[0]).toBe(queryKeys.admin.hotelOwnersAll[0])
    expect(queryKeys.admin.places(1, 10, '', undefined)[0]).toBe(queryKeys.admin.placesAll[0])
  })
})
