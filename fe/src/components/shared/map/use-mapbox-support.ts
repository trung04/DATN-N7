import { useMemo } from 'react'
import mapboxgl from 'mapbox-gl'

export const DEFAULT_VIETNAM_CENTER: [number, number] = [108.2022, 16.0544]

export function isMapboxSupported(): boolean {
  try {
    return mapboxgl.supported()
  } catch {
    return false
  }
}

export function useMapboxSupport(): boolean {
  return useMemo(() => isMapboxSupported(), [])
}
