import type { FeatureCollection, Point } from 'geojson'
import type { MapPlacePoint } from '@/types/domain'

type MapPlaceProperties = Pick<MapPlacePoint, 'id' | 'name' | 'categoryCode' | 'categoryName'>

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

export function mapPlacesToGeoJson(
  places: MapPlacePoint[],
): FeatureCollection<Point, MapPlaceProperties> {
  return {
    type: 'FeatureCollection',
    features: places.map(place => ({
      type: 'Feature',
      id: place.id,
      geometry: { type: 'Point', coordinates: [place.lng, place.lat] },
      properties: {
        id: place.id,
        name: place.name,
        categoryCode: place.categoryCode,
        categoryName: place.categoryName,
      },
    })),
  }
}

export function toggleCategory(selected: string[], categoryCode: string): string[] {
  return (selected.includes(categoryCode)
    ? selected.filter(code => code !== categoryCode)
    : [...selected, categoryCode]
  ).sort()
}
