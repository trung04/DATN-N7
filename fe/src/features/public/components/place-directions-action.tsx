import { useState } from 'react'
import { ExternalLink, Loader2, Navigation, Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import type { PlaceDistanceResult } from '@/types/domain'

function formatDuration(minutes: number): string {
  if (minutes < 1) return '< 1 phút'
  if (minutes < 60) return `~${Math.round(minutes)} phút`
  const hours = Math.floor(minutes / 60)
  const mins = Math.round(minutes % 60)
  return mins > 0 ? `~${hours} giờ ${mins} phút` : `~${hours} giờ`
}

export function PlaceDirectionsAction({
  placeId,
  lat,
  lng,
}: {
  placeId: string
  lat?: number
  lng?: number
}) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<PlaceDistanceResult | null>(null)
  const [origin, setOrigin] = useState<{ lat: number; lng: number } | null>(null)

  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null
  }

  const handleLoadDirections = () => {
    if (!navigator.geolocation) {
      setError('Trình duyệt không hỗ trợ lấy vị trí hiện tại.')
      return
    }
    setLoading(true)
    setError('')
    navigator.geolocation.getCurrentPosition(
      async position => {
        const userLat = position.coords.latitude
        const userLng = position.coords.longitude
        setOrigin({ lat: userLat, lng: userLng })
        try {
          const distance = await api.placeDistance(placeId, userLat, userLng, 'driving')
          setResult(distance)
        } catch (err) {
          setError(errorMessage(err))
        } finally {
          setLoading(false)
        }
      },
      geoError => {
        setLoading(false)
        if (geoError.code === geoError.PERMISSION_DENIED) {
          setError('Bạn đã từ chối quyền truy cập vị trí. Hãy cấp quyền để tính đường đi.')
        } else {
          setError('Không lấy được vị trí hiện tại. Vui lòng thử lại.')
        }
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  }

  const googleMapsUrl = origin
    ? `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${lat},${lng}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        disabled={loading}
        onClick={handleLoadDirections}
        className="gap-1.5"
      >
        {loading ? <Loader2 size={15} className="animate-spin" /> : <Navigation size={15} />}
        <span>{loading ? 'Đang tính đường đi...' : 'Đường đi'}</span>
      </Button>

      {result && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-700">
          <span className="inline-flex items-center gap-1 font-semibold text-[#1E3A5F]">
            <Route size={13} />
            {result.source === 'mapbox_directions' && result.routeDistanceKm !== null
              ? `Cách bạn ${result.routeDistanceKm.toFixed(1)} km`
              : `Cách bạn ~${result.straightLineKm.toFixed(1)} km (đường chim bay)`}
          </span>
          {result.source === 'mapbox_directions' && result.travelMinutes !== null && (
            <span className="text-slate-600">· {formatDuration(result.travelMinutes)} lái xe</span>
          )}
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[#1E3A5F] hover:underline"
          >
            <span>Mở Google Maps</span>
            <ExternalLink size={12} />
          </a>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
