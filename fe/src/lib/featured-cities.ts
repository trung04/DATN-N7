import type { PlaceCatalogOptions } from '@/types/domain'

/**
 * Returns top cities sorted by place count descending (tie-broken by Vietnamese alphabetical order).
 * Falls back to `options.cities` when `cityCounts` is empty or unavailable.
 */
export function getTopCities(
  options: Pick<PlaceCatalogOptions, 'cities' | 'cityCounts'> | null | undefined,
  limit = 4,
): string[] {
  if (!options || limit <= 0) return []
  const counts = options.cityCounts ?? {}
  const entries = Object.entries(counts).filter(
    ([city, count]) => city.trim().length > 0 && Number.isFinite(count) && count > 0,
  )
  if (entries.length > 0) {
    return entries
      .sort(([cityA, countA], [cityB, countB]) =>
        countB - countA || cityA.localeCompare(cityB, 'vi'),
      )
      .slice(0, limit)
      .map(([city]) => city)
  }
  return [...new Set((options.cities ?? []).map(city => city.trim()).filter(Boolean))].slice(0, limit)
}
