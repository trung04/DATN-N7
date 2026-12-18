import type { FeatureCollection, Point } from 'geojson'
import type { Destination, MapPlacePoint } from '@/types/domain'

export type PoiMarkerCategory =
  | 'hotel'
  | 'restaurant'
  | 'cafe'
  | 'attraction'
  | 'shopping'
  | 'default'

type MapPlaceProperties = Pick<MapPlacePoint, 'id' | 'name' | 'categoryCode' | 'categoryName'> & {
  markerCategory: PoiMarkerCategory
  sortKey: number
  selected: boolean
}

export function resolvePoiMarkerCategory(
  place: Pick<MapPlacePoint, 'categoryCode' | 'categoryName'>,
): PoiMarkerCategory {
  const code = place.categoryCode?.trim().toUpperCase() ?? ''
  const label = (place.categoryName ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

  if (code === 'HOTEL' || /\b(hotel|resort|hostel|motel|homestay|villa|khach san|luu tru)\b/.test(label)) {
    return 'hotel'
  }
  if (/\b(cafe|coffee|ca phe|tra sua|tea|bakery|bar|pub)\b/.test(label)) {
    return 'cafe'
  }
  if (code === 'RESTAURANT' || /\b(restaurant|nha hang|an uong|quan an|am thuc|food)\b/.test(label)) {
    return 'restaurant'
  }
  if (/\b(shop|store|mall|market|sieu thi|cho|mua sam|supermarket|convenience)\b/.test(label)) {
    return 'shopping'
  }
  if (
    code === 'ATTRACTION' ||
    /\b(attraction|diem tham quan|museum|bao tang|park|cong vien|beach|bai bien|landmark|temple|chua|pagoda)\b/.test(label)
  ) {
    return 'attraction'
  }
  return 'default'
}

const cityCenters: Record<string, [number, number]> = {
  'Đà Nẵng': [108.2022, 16.0544],
  'Hà Nội': [105.8342, 21.0278],
  'Huế': [107.5909, 16.4637],
  'Đà Lạt': [108.4583, 11.9404],
  'Nha Trang': [109.1967, 12.2388],
  'Hồ Chí Minh': [106.6297, 10.8231],
}

export function itineraryMapCenter(city: string): [number, number] {
  const exactCenter = cityCenters[city]
  if (exactCenter) return exactCenter

  const partialMatch = Object.entries(cityCenters).find(([knownCity]) => city.includes(knownCity))
  return partialMatch?.[1] ?? [106.5, 16]
}

function computePlaceSortKey(place: MapPlacePoint): number {
  const rating = typeof place.rating === 'number' && Number.isFinite(place.rating) ? place.rating : 3.5
  const reviews = typeof place.reviewCount === 'number' && place.reviewCount > 0 ? place.reviewCount : 0
  const sourceBonus = place.source === 'BACKEND' ? 20 : 0
  const popularity = rating * Math.log10(reviews + 10) * 10
  return Math.max(0, Math.round((1000 - sourceBonus - popularity) * 10) / 10)
}

export function mapPlacesToGeoJson(
  places: MapPlacePoint[],
  selectedPlaceId: string | null = null,
): FeatureCollection<Point, MapPlaceProperties> {
  return {
    type: 'FeatureCollection',
    features: places.map(place => {
      const selected = selectedPlaceId !== null && place.id === selectedPlaceId
      return {
        type: 'Feature',
        id: place.id,
        geometry: { type: 'Point', coordinates: [place.lng, place.lat] },
        properties: {
          id: place.id,
          name: place.name,
          categoryCode: place.categoryCode,
          categoryName: place.categoryName,
          markerCategory: resolvePoiMarkerCategory(place),
          sortKey: selected ? 0 : computePlaceSortKey(place),
          selected,
        },
      }
    }),
  }
}

export function toggleCategory(selected: string[], categoryCode: string): string[] {
  return (selected.includes(categoryCode)
    ? selected.filter(code => code !== categoryCode)
    : [...selected, categoryCode]
  ).sort()
}

export function destinationToMapPoint(place: Destination): MapPlacePoint | null {
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return null
  return {
    id: place.id,
    source: 'BACKEND',
    name: place.name,
    categoryCode: null,
    categoryName: place.category,
    lat: place.lat!,
    lng: place.lng!,
    address: place.region || place.city,
    city: place.city,
    description: place.description,
    rating: place.rating,
    reviewCount: place.reviewCount,
    estimatedVisitDurationMinutes: place.estimatedVisitDurationMinutes,
    image: place.image ?? null,
    openingHours: place.openingHours ?? undefined,
    price: place.price,
  }
}
