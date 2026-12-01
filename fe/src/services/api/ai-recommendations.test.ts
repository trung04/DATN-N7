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

  it('sends the chat intent and planner payload without client identity', async () => {
    transport.mockResolvedValueOnce({
      data: { conversationId: 'c1', intent: 'recommendation', status: 'answered', message: 'ok', messageSource: 'gemini', degraded: false, result: { type: 'recommendation', pois: [] } },
      status: 200, statusText: 'OK', headers: {}, config: {},
    })
    await api.chat({
      message: 'Tôi muốn trải nghiệm ẩm thực Đà Nẵng',
      intent: 'recommendation',
      usePreferences: true,
    })

    const config = transport.mock.calls[0]?.[0] as AxiosRequestConfig
    expect(config).toMatchObject({ method: 'post', url: '/ai/chat' })
    expect(JSON.parse(config.data as string)).toEqual({
      message: 'Tôi muốn trải nghiệm ẩm thực Đà Nẵng',
      intent: 'recommendation',
      usePreferences: true,
    })
  })

  it('calls the public explore chat endpoint for unauthenticated discovery', async () => {
    transport.mockResolvedValueOnce({
      data: { conversationId: 'c-guest', intent: 'recommendation', status: 'answered', message: 'ok', messageSource: 'gemini', degraded: false, result: { type: 'recommendation', pois: [] } },
      status: 200, statusText: 'OK', headers: {}, config: {},
    })
    await api.exploreChat({
      message: 'Địa điểm biển đẹp ở Đà Nẵng',
      conversationId: 'c-guest',
    })

    const config = transport.mock.calls[0]?.[0] as AxiosRequestConfig
    expect(config).toMatchObject({ method: 'post', url: '/ai/explore/chat' })
    expect(JSON.parse(config.data as string)).toEqual({
      message: 'Địa điểm biển đẹp ở Đà Nẵng',
      conversationId: 'c-guest',
    })
  })
})
