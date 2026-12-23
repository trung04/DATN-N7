import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, Clock3, MapPin, Plus, Star, X } from 'lucide-react'
import { summarizeOpeningHours } from '@/lib/opening-hours'
import { travelImage } from '@/lib/travel-images'
import { currency } from '@/lib/utils'
import type { MapPlacePoint } from '@/types/domain'

export function ItineraryPoiHoverCard({
  place,
  city,
  position,
  onMouseEnter,
  onMouseLeave,
  onAdd,
  allowAdd = true,
  onClose,
}: {
  place: MapPlacePoint
  city: string
  position: { x: number; y: number }
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  onAdd: (place: MapPlacePoint) => void
  allowAdd?: boolean
  onClose: () => void
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const fallback = travelImage(place.city || city)
  const imageSrc = !imgFailed && place.image ? place.image : fallback
  const openingSummary = summarizeOpeningHours(place.openingHours)
  const isBackendPlace = place.source === 'BACKEND'

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      className="absolute z-30 -translate-x-1/2 -translate-y-full pb-3"
    >
      <div
        role="dialog"
        aria-label={`Thông tin nhanh ${place.name}`}
        className="w-[276px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex gap-2.5 p-2.5">
          <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100">
            {imageSrc ? (
              <img
                src={imageSrc}
                alt={place.name}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-slate-400">
                <MapPin size={18} />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-1">
              <p className="line-clamp-2 text-xs font-bold leading-snug text-slate-900">
                {place.name}
              </p>
              <button
                type="button"
                aria-label="Đóng thẻ xem nhanh"
                onClick={onClose}
                className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={13} />
              </button>
            </div>
            {place.categoryName && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-[#1E3A5F]">
                {place.categoryName}
              </p>
            )}
            {typeof place.rating === 'number' && place.rating > 0 && (
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600">
                <Star size={11} className="text-amber-500" fill="currentColor" />
                <span className="font-semibold text-slate-900">{place.rating.toFixed(1)}</span>
                {typeof place.reviewCount === 'number' && place.reviewCount > 0 && (
                  <span>({place.reviewCount.toLocaleString('vi-VN')})</span>
                )}
              </p>
            )}
          </div>
        </div>

        {(place.address || openingSummary) && (
          <div className="space-y-0.5 border-t border-slate-100 px-2.5 py-1.5 text-[11px] text-slate-600">
            {place.address && (
              <p className="flex items-center gap-1 truncate">
                <MapPin size={11} className="shrink-0 text-slate-400" />
                <span className="truncate">{place.address}</span>
              </p>
            )}
            {openingSummary && (
              <p className="flex items-center gap-1 truncate text-[#1E3A5F]">
                <Clock3 size={11} className="shrink-0" />
                <span className="truncate">{openingSummary}</span>
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-2.5 py-2">
          {allowAdd && <button
            type="button"
            onClick={() => onAdd(place)}
            className="inline-flex items-center gap-1 rounded-full bg-[#1E3A5F] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-brand-navy-hover"
          >
            <Plus size={12} />
            Thêm vào lịch
          </button>}
          {isBackendPlace ? (
            <Link
              to={`/explore/${place.id}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#1E3A5F] hover:underline"
            >
              Xem chi tiết
              <ArrowRight size={11} />
            </Link>
          ) : (
            <span className="truncate text-[11px] text-slate-500">
              {typeof place.price === 'number'
                ? place.price > 0
                  ? currency(place.price)
                  : 'Miễn phí'
                : place.city ?? city}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
