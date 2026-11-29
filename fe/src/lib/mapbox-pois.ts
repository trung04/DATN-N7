import type { MapPlacePage, MapPlacePoint, MapPlaceQuery } from '@/types/domain'

interface TilequeryFeature {
  id?: string | number
  geometry?: { type?: string; coordinates?: unknown }
  properties?: Record<string, unknown>
}

interface TilequeryResponse {
  features?: TilequeryFeature[]
}

export class MapboxPoiError extends Error {
  constructor(readonly status: number | null, message = 'Mapbox POI request failed') {
    super(message)
    this.name = 'MapboxPoiError'
  }
}

function radians(value: number): number {
  return value * Math.PI / 180
}

function distanceMeters(left: [number, number], right: [number, number]): number {
  const earthRadius = 6_371_000
  const deltaLat = radians(right[1] - left[1])
  const deltaLng = radians(right[0] - left[0])
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(radians(left[1])) * Math.cos(radians(right[1])) * Math.sin(deltaLng / 2) ** 2
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function text(properties: Record<string, unknown>, key: string): string | undefined {
  const value = properties[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function classify(properties: Record<string, unknown>): { code: string | null; name: string | null } {
  const broadClass = text(properties, 'class')?.toLowerCase() ?? ''
  const type = text(properties, 'type') ?? text(properties, 'category_en') ?? ''
  const normalizedType = type.toLowerCase()
  if (broadClass === 'lodging' || /hotel|hostel|motel|resort/.test(normalizedType)) return { code: 'HOTEL', name: 'Khách sạn' }
  if (broadClass === 'food_and_drink' || /restaurant|cafe|coffee|bar|food/.test(normalizedType)) return { code: 'RESTAURANT', name: 'Nhà hàng' }
  if (['arts_and_entertainment', 'historic', 'landmark', 'park_like', 'sport_and_leisure', 'visitor_amenities'].includes(broadClass)) return { code: 'ATTRACTION', name: 'Điểm tham quan' }
  return { code: null, name: type || null }
}

function toPoint(feature: TilequeryFeature, index: number): MapPlacePoint | null {
  const coordinates = feature.geometry?.coordinates
  if (!Array.isArray(coordinates) || coordinates.length < 2 || !coordinates.every(value => typeof value === 'number' && Number.isFinite(value))) return null
  const properties = feature.properties ?? {}
  const name = text(properties, 'name_vi') ?? text(properties, 'name') ?? text(properties, 'name_en')
  if (!name) return null
  const category = classify(properties)
  const rawId = text(properties, 'mapbox_id') ?? String(feature.id ?? `${coordinates[0]}:${coordinates[1]}:${index}`)
  return {
    id: `mapbox:${rawId}`,
    source: 'MAPBOX',
    name,
    categoryCode: category.code,
    categoryName: category.name,
    lng: coordinates[0] as number,
    lat: coordinates[1] as number,
  }
}

export async function fetchMapboxPois(query: MapPlaceQuery, token: string, signal: AbortSignal): Promise<MapPlacePage> {
  const [west, south, east, north] = query.bbox
  const center: [number, number] = [(west + east) / 2, (south + north) / 2]
  const radius = Math.max(100, Math.ceil(distanceMeters(center, [east, north])))
  const params = new URLSearchParams({
    access_token: token,
    radius: String(radius),
    limit: '50',
    layers: 'poi_label',
    geometry: 'point',
    dedupe: 'true',
  })
  let response: Response
  try {
    response = await fetch(`https://api.mapbox.com/v4/mapbox.mapbox-streets-v8/tilequery/${center[0]},${center[1]}.json?${params}`, { signal })
  } catch (error) {
    if (signal.aborted) throw error
    throw new MapboxPoiError(null, error instanceof Error ? error.message : undefined)
  }
  if (!response.ok) throw new MapboxPoiError(response.status)
  const payload = await response.json() as TilequeryResponse
  const deduplicated = new Map<string, MapPlacePoint>()
  for (const [index, feature] of (payload.features ?? []).entries()) {
    const point = toPoint(feature, index)
    if (!point) continue
    if (point.lng < west || point.lng > east || point.lat < south || point.lat > north) continue
    if (query.categoryCodes.length && (!point.categoryCode || !query.categoryCodes.includes(point.categoryCode))) continue
    deduplicated.set(point.id, point)
  }
  const data = [...deduplicated.values()]
  return { data, meta: { returned: data.length, limit: 50, truncated: (payload.features?.length ?? 0) >= 50, zoom: query.zoom, provider: 'MAPBOX' } }
}

export async function loadMapPois(
  query: MapPlaceQuery,
  token: string,
  signal: AbortSignal,
  backendFallback: () => Promise<MapPlacePage>,
): Promise<MapPlacePage> {
  try {
    return await fetchMapboxPois(query, token, signal)
  } catch (error) {
    if (signal.aborted) throw error
    const fallback = await backendFallback()
    return { ...fallback, meta: { ...fallback.meta, provider: 'BACKEND_FALLBACK' } }
  }
}
