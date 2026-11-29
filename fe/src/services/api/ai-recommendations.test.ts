import type { AxiosRequestConfig } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { transport } = vi.hoisted(() => ({ transport: vi.fn() }))
vi.mock('axios', async importOriginal => {
  const actual = await importOriginal<typeof import('axios')>()
  return { ...actual, default: { ...actual.default, create: (config: AxiosRequestConfig) => actual.default.create({ ...config, adapter: transport }) } }
})

import { api } from './client'

describe('travel recommendation API', () => {
  beforeEach(() => {
    transport.mockReset()
    transport.mockResolvedValue({ data: [], status: 200, statusText: 'OK', headers: {}, config: {} })
  })

  it('uses the backend preference flag without sending client-controlled identity', async () => {
    await api.recommend('Biển yên tĩnh', { userId: 'client-user-id', usePreferences: true })

    const config = transport.mock.calls[0]?.[0] as AxiosRequestConfig
    expect(config).toMatchObject({ method: 'post', url: '/ai/recommendations' })
    expect(JSON.parse(config.data as string)).toEqual({
      query: 'Biển yên tĩnh',
      usePreferences: true,
    })
  })
})
