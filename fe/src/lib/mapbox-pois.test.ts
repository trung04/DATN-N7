import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchMapboxPois, loadMapPois, MapboxPoiError } from './mapbox-pois'

const query = {
  bbox: [108.20, 16.04, 108.26, 16.09] as [number, number, number, number],
  zoom: 14,
  categoryCodes: ['RESTAURANT'],
  view: 'card' as const,
}

describe('Map viewport POIs', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('queries the Streets POI layer and normalizes matching features', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [{
          id: 42,
          geometry: { type: 'Point', coordinates: [108.23, 16.06] },
          properties: { name: 'Mì Quảng Bà Mua', class: 'food_and_drink', type: 'Restaurant' },
        }],
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchMapboxPois(query, 'pk.test', new AbortController().signal)

    const requestedUrl = String(fetchMock.mock.calls[0]?.[0])
    expect(requestedUrl).toContain('mapbox.mapbox-streets-v8/tilequery/')
    expect(requestedUrl).toContain('layers=poi_label')
    expect(result.meta.provider).toBe('MAPBOX')
    expect(result.data[0]).toMatchObject({ source: 'MAPBOX', name: 'Mì Quảng Bà Mua', categoryCode: 'RESTAURANT' })
  })

  it('merges Web DB places and Mapbox v4 Tilequery POIs while deduplicating overlapping spots', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            id: 1,
            geometry: { type: 'Point', coordinates: [108.24001, 16.06001] },
            properties: { name: 'Hải sản Mỹ Khê', class: 'food_and_drink', type: 'Restaurant' },
          },
          {
            id: 2,
            geometry: { type: 'Point', coordinates: [108.23, 16.05] },
            properties: { name: 'Quán Lâm Béo', class: 'food_and_drink', type: 'Restaurant' },
          },
        ],
      }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const backend = vi.fn().mockResolvedValue({
      data: [{
        id: 'db-1',
        source: 'BACKEND',
        name: 'Hải sản Mỹ Khê',
        categoryCode: 'RESTAURANT',
        categoryName: 'Nhà hàng',
        lat: 16.06,
        lng: 108.24,
        rating: 4.8,
        reviewCount: 400,
      }],
      meta: { returned: 1, limit: 200, truncated: false, zoom: 14 },
    })

    const result = await loadMapPois(query, 'pk.test', new AbortController().signal, backend)

    expect(backend).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(result.meta.provider).toBe('MAPBOX')
    expect(result.data.map(item => item.name)).toEqual(['Hải sản Mỹ Khê', 'Quán Lâm Béo'])
    expect(result.data[0]?.source).toBe('BACKEND')
    expect(result.data[1]?.source).toBe('MAPBOX')
  })

  it('keeps backend POIs when Mapbox Tilequery fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }))
    const backend = vi.fn().mockResolvedValue({
      data: [{
        id: 'db-1',
        source: 'BACKEND',
        name: 'Bãi biển Mỹ Khê',
        categoryCode: 'ATTRACTION',
        categoryName: 'Điểm tham quan',
        lat: 16.06,
        lng: 108.24,
      }],
      meta: { returned: 1, limit: 200, truncated: false, zoom: 14 },
    })

    const result = await loadMapPois(query, 'pk.test', new AbortController().signal, backend)

    expect(backend).toHaveBeenCalledOnce()
    expect(result.meta.provider).toBe('BACKEND_FALLBACK')
    expect(result.data[0]?.name).toBe('Bãi biển Mỹ Khê')
  })

  it('exposes Mapbox HTTP failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }))
    await expect(fetchMapboxPois(query, 'pk.test', new AbortController().signal)).rejects.toEqual(expect.any(MapboxPoiError))
  })
})
