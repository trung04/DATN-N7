import { describe, expect, it } from 'vitest'
import { queryKeys } from './query-keys'

describe('queryKeys', () => {
  it('maintains stable prefix hierarchy for cache invalidation', () => {
    expect(queryKeys.admin.hotels({ page: 1, limit: 10, sortBy: 'createdAt', sortOrder: 'DESC' })[0])
      .toBe(queryKeys.admin.hotelsAll[0])
    expect(queryKeys.admin.users({ page: 1, limit: 10, sortBy: 'createdAt', sortOrder: 'DESC' })[0])
      .toBe(queryKeys.admin.usersAll[0])
    expect(queryKeys.favorites('u-1')).toEqual(['favorites', 'u-1'])
    expect(queryKeys.myProfile('u-1')).toEqual(['my-profile', 'u-1'])
  })
})
