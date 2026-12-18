import type { AxiosRequestConfig } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { transport } = vi.hoisted(() => ({ transport: vi.fn() }))
vi.mock('axios', async importOriginal => {
  const actual = await importOriginal<typeof import('axios')>()
  return { ...actual, default: { ...actual.default, create: (config: AxiosRequestConfig) => actual.default.create({ ...config, adapter: transport }) } }
})

import { api } from './client'

describe('public places pagination API', () => {
  beforeEach(() => {
    transport.mockReset()
    transport.mockResolvedValue({
      data: {
        data: [{ id: 'place-1', name: 'Cầu Rồng', city: 'Đà Nẵng', category: 'ATTRACTION', address: 'Hải Châu', status: 'ACTIVE', averageRating: 4.7, reviewCount: 100, primaryImageUrl: null, price: null }],
        meta: { page: 2, limit: 10, total: 1700 },
      },
      status: 200,
      statusText: 'OK',
      headers: {},
      config: {},
    })
  })

  it('requests only the selected page and preserves pagination metadata', async () => {
    const result = await api.publicPlaces({
      page: 2,
      limit: 10,
      city: 'Đà Nẵng',
      categoryCode: 'ATTRACTION',
      sortBy: 'averageRating',
      sortOrder: 'DESC',
    })

    const placeRequests = transport.mock.calls.map(([config]) => config as AxiosRequestConfig).filter(config => config.url === '/places')
    expect(placeRequests).toHaveLength(1)
    expect(placeRequests[0]?.params).toEqual({
      page: 2,
      limit: 10,
      city: 'Đà Nẵng',
      categoryCode: 'ATTRACTION',
      status: 'ACTIVE',
      sortBy: 'averageRating',
      sortOrder: 'DESC',
    })
    expect(result.meta).toEqual({ page: 2, limit: 10, total: 1700 })
    expect(result.data[0]).toMatchObject({ id: 'place-1', name: 'Cầu Rồng', category: 'Điểm tham quan', rating: 4.7 })
  })

  it('sends a semantic search with the selected filters and pagination', async () => {
    const signal = new AbortController().signal
    const result = await api.publicPlaces({
      page: 2,
      limit: 10,
      search: '  nơi ngắm hoàng hôn  ',
      city: 'Đà Nẵng',
      categoryCode: 'ATTRACTION',
      sortBy: 'name',
      sortOrder: 'ASC',
      relevance: true,
      searchMode: 'semantic',
    }, signal)

    const config = transport.mock.calls[0]?.[0] as AxiosRequestConfig
    expect(config).toMatchObject({ method: 'post', url: '/ai/places/search', signal })
    expect(JSON.parse(config.data as string)).toEqual({
      page: 2,
      limit: 10,
      search: 'nơi ngắm hoàng hôn',
      city: 'Đà Nẵng',
      categoryCode: 'ATTRACTION',
      sortBy: 'name',
      sortOrder: 'ASC',
      relevance: true,
    })
    expect(result.meta).toEqual({ page: 2, limit: 10, total: 1700 })

    transport.mockClear()
    await api.publicPlaces({
      page: 1,
      limit: 10,
      search: 'bien my khe',
      sortBy: 'name',
      sortOrder: 'ASC',
      searchMode: 'keyword',
    }, signal)
    const keywordConfig = transport.mock.calls[0]?.[0] as AxiosRequestConfig
    expect(keywordConfig).toMatchObject({ method: 'get', url: '/places', signal })
    expect(keywordConfig.params).toMatchObject({
      page: 1,
      limit: 10,
      search: 'bien my khe',
      status: 'ACTIVE',
    })
  })

  it('loads public filter options without loading place pages', async () => {
    transport.mockResolvedValueOnce({
      data: { cities: ['Đà Nẵng'], categories: [{ code: 'ATTRACTION', name: 'Điểm tham quan' }] },
      status: 200,
      statusText: 'OK',
      headers: {},
      config: {},
    })

    await expect(api.publicPlaceOptions()).resolves.toEqual({ cities: ['Đà Nẵng'], cityCounts: {}, categories: [{ code: 'ATTRACTION', name: 'Điểm tham quan' }], topics: [] })
    const requests = transport.mock.calls.map(([config]) => config as AxiosRequestConfig)
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe('/places/options')
  })

  it('loads one destination directly by id', async () => {
    transport.mockResolvedValueOnce({
      data: { id: 'place-1', name: 'Cầu Rồng', city: 'Đà Nẵng', category: 'ATTRACTION', address: 'Hải Châu', description: 'Biểu tượng thành phố', tags: ['check-in'], status: 'ACTIVE', averageRating: 4.7, reviewCount: 100, primaryImageUrl: null, price: null },
      status: 200,
      statusText: 'OK',
      headers: {},
      config: {},
    })

    await expect(api.publicPlace('place-1')).resolves.toMatchObject({ id: 'place-1', description: 'Biểu tượng thành phố', tags: ['check-in'] })
    expect((transport.mock.calls[0]?.[0] as AxiosRequestConfig).url).toBe('/places/place-1')
  })
})
