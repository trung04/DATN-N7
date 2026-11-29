import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchMapboxPois, loadMapPois, MapboxPoiError } from './mapbox-pois'

const query = {
  bbox: [108.20, 16.04, 108.26, 16.09] as [number, number, number, number],
  zoom: 14,
  categoryCodes: ['RESTAURANT'],
  view: 'card' as const,
}

describe('Mapbox viewport POIs', () => {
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

  it('uses the backend only when Mapbox fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }))
    const backend = vi.fn().mockResolvedValue({ data: [], meta: { returned: 0, limit: 200, truncated: false, zoom: 14 } })

    const result = await loadMapPois(query, 'pk.test', new AbortController().signal, backend)

    expect(backend).toHaveBeenCalledOnce()
    expect(result.meta.provider).toBe('BACKEND_FALLBACK')
  })

  it('does not fallback for a valid empty Mapbox response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ features: [] }) }))
    const backend = vi.fn()

    const result = await loadMapPois(query, 'pk.test', new AbortController().signal, backend)

    expect(result.data).toEqual([])
    expect(result.meta.provider).toBe('MAPBOX')
    expect(backend).not.toHaveBeenCalled()
  })

  it('exposes Mapbox HTTP failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }))
    await expect(fetchMapboxPois(query, 'pk.test', new AbortController().signal)).rejects.toEqual(expect.any(MapboxPoiError))
  })
})
