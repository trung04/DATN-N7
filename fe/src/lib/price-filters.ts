const DEFAULT_MAX_PRICE_OPTIONS = [1000000, 1500000, 2500000, 4000000]

function roundPriceStep(value: number): number {
  if (value >= 5_000_000) return Math.ceil(value / 500_000) * 500_000
  if (value >= 1_000_000) return Math.ceil(value / 250_000) * 250_000
  return Math.max(100_000, Math.ceil(value / 100_000) * 100_000)
}

/**
 * Computes up to 4 rounded ascending max-price thresholds from real room base prices in the DB.
 * Falls back to defaults when no valid positive prices are available yet.
 */
export function buildPriceFilterOptions(
  prices: readonly number[],
  fallback: readonly number[] = DEFAULT_MAX_PRICE_OPTIONS,
): number[] {
  const valid = prices.filter(price => Number.isFinite(price) && price > 0)
  if (!valid.length) return [...fallback]

  const minPrice = Math.min(...valid)
  const maxPrice = Math.max(...valid)
  if (minPrice >= maxPrice) {
    return [roundPriceStep(maxPrice)]
  }

  const ratios = [0.25, 0.5, 0.75, 1]
  const rawSteps = ratios.map(ratio =>
    roundPriceStep(minPrice + (maxPrice - minPrice) * ratio),
  )
  return [...new Set(rawSteps)].sort((a, b) => a - b)
}
