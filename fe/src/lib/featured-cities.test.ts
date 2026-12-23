import { describe, expect, it } from 'vitest'
import { getTopCities } from './featured-cities'

describe('getTopCities', () => {
  it('sorts cities by place count descending and tie-breaks alphabetically in Vietnamese', () => {
    const result = getTopCities(
      {
        cities: ['Huế', 'Đà Nẵng', 'Đà Lạt', 'Quảng Nam', 'Hà Nội'],
        cityCounts: {
          'Huế': 18,
          'Đà Nẵng': 65,
          'Đà Lạt': 18,
          'Quảng Nam': 30,
          'Hà Nội': 5,
        },
      },
      4,
    )
    expect(result).toEqual(['Đà Nẵng', 'Quảng Nam', 'Đà Lạt', 'Huế'])
  })

  it('ignores zero/invalid counts and falls back to options.cities when cityCounts is empty', () => {
    expect(getTopCities({ cities: ['Đà Nẵng', 'Huế'], cityCounts: { 'Đà Nẵng': 0 } }, 3)).toEqual([
      'Đà Nẵng',
      'Huế',
    ])
    expect(getTopCities(undefined, 3)).toEqual([])
  })
})
