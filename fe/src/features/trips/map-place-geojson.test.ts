import { describe, expect, it } from 'vitest'
import { itineraryMapCenter, mapPlacesToGeoJson, toggleCategory } from './map-place-geojson'

describe('map place presentation data', () => {
  it('keeps marker properties and lower sortKey for higher-rated popular places', () => {
    const geojson = mapPlacesToGeoJson([
      {
        id: 'place-low',
        source: 'MAPBOX',
        name: 'Điểm nhỏ',
        categoryCode: 'ATTRACTION',
        categoryName: 'Điểm tham quan',
        lat: 16.06,
        lng: 108.22,
      },
      {
        id: 'place-high',
        source: 'BACKEND',
        name: 'Cầu Rồng',
        categoryCode: 'ATTRACTION',
        categoryName: 'Điểm tham quan',
        lat: 16.061,
        lng: 108.227,
        rating: 4.8,
        reviewCount: 1500,
      },
    ])

    expect(geojson.features).toHaveLength(2)
    expect(geojson.features[1]?.properties).toMatchObject({
      id: 'place-high',
      name: 'Cầu Rồng',
      categoryCode: 'ATTRACTION',
      categoryName: 'Điểm tham quan',
    })
    expect(geojson.features[1]!.properties.sortKey).toBeLessThan(
      geojson.features[0]!.properties.sortKey,
    )

    const selectedGeojson = mapPlacesToGeoJson(
      [
        {
          id: 'place-low',
          source: 'MAPBOX',
          name: 'Điểm nhỏ',
          categoryCode: 'ATTRACTION',
          categoryName: 'Điểm tham quan',
          lat: 16.06,
          lng: 108.22,
        },
      ],
      'place-low',
    )
    expect(selectedGeojson.features[0]?.properties).toMatchObject({
      selected: true,
      sortKey: 0,
    })
  })

  it('toggles category filters without duplicates and keeps stable ordering', () => {
    expect(toggleCategory(['RESTAURANT'], 'ATTRACTION')).toEqual(['ATTRACTION', 'RESTAURANT'])
    expect(toggleCategory(['ATTRACTION', 'RESTAURANT'], 'ATTRACTION')).toEqual(['RESTAURANT'])
  })

  it('uses a known city when the itinerary contains multiple destinations', () => {
    expect(itineraryMapCenter('Đà Nẵng, Hội An')).toEqual([108.2022, 16.0544])
  })
})
