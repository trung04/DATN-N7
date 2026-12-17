import { useQuery } from '@tanstack/react-query'
import { isMock } from '@/services'
import { api } from '@/services/api/client'

export const mapSettingsQueryKey = ['public-map-settings'] as const

export function useMapboxToken() {
  const enabled = import.meta.env.VITE_MAPBOX_ENABLED !== 'false'
  const settings = useQuery({ queryKey: mapSettingsQueryKey, queryFn: api.publicMapSettings, enabled: enabled && !isMock, staleTime: 60_000 })
  if (!enabled) return undefined
  return settings.data?.mapboxToken?.trim() || import.meta.env.VITE_MAPBOX_ACCESS_TOKEN?.trim()
}
