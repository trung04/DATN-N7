import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios'
import { localizedErrorMessage } from '@/lib/error-messages'
import { DomainError } from '@/lib/errors'

export const apiBaseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1'
export const aiRequestTimeoutMs = 120000

export function apiAssetUrl(path: string): string {
  return new URL(path, new URL(apiBaseURL, window.location.origin)).href
}

export const httpClient = axios.create({
  baseURL: apiBaseURL,
  withCredentials: true,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

const sessionClient = axios.create({
  baseURL: apiBaseURL,
  withCredentials: true,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

type RetriableRequest = InternalAxiosRequestConfig & { _sessionRetry?: boolean }
let refreshRequest: Promise<void> | null = null

httpClient.interceptors.response.use(undefined, async (error: AxiosError) => {
  const config = error.config as RetriableRequest | undefined
  const path = config?.url ?? ''
  const canRefresh = error.response?.status === 401 && config && !config._sessionRetry
    && !['/auth/login', '/auth/refresh', '/auth/logout'].some(route => path.endsWith(route))
  if (!canRefresh) throw error

  config._sessionRetry = true
  refreshRequest ??= sessionClient.post<void>('/auth/refresh').then(() => undefined).finally(() => { refreshRequest = null })
  try {
    await refreshRequest
    return await httpClient.request(config)
  } catch {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('smarttravel:unauthorized'))
    throw error
  }
})

export async function request<T>(config: AxiosRequestConfig): Promise<T> {
  if (!apiBaseURL) throw new DomainError('CONFIG', 'Chưa cấu hình VITE_API_BASE_URL cho chế độ API.')
  try {
    return (await httpClient.request<T>(config)).data
  } catch (error) {
    if (error instanceof AxiosError) {
      const response = error.response?.data as { detail?: unknown; message?: unknown; code?: string } | undefined
      const status = error.response?.status ?? 0
      throw new DomainError(
        response?.code ?? 'HTTP_ERROR',
        localizedErrorMessage(response?.detail ?? response?.message, response?.code, status),
        status,
      )
    }
    throw error
  }
}
