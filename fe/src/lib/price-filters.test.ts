import { describe, expect, it } from 'vitest'
import { buildPriceFilterOptions } from './price-filters'

describe('buildPriceFilterOptions', () => {
  it('derives deduplicated rounded ascending options from room prices', () => {
    const result = buildPriceFilterOptions([0, -100, 400_000, 1_200_000, 2_500_000, 4_000_000])
    expect(result.length).toBeGreaterThanOrEqual(2)
    expect(result.length).toBeLessThanOrEqual(4)
    expect([...result].sort((a, b) => a - b)).toEqual(result)
    expect(result[result.length - 1]).toBeGreaterThanOrEqual(4_000_000)
  })

  it('handles single price and empty input gracefully', () => {
    expect(buildPriceFilterOptions([1_200_000])).toEqual([1_250_000])
    expect(buildPriceFilterOptions([0, Number.NaN])).toEqual([1_000_000, 1_500_000, 2_500_000, 4_000_000])
  })
})
