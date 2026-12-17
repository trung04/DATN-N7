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
  })
})
