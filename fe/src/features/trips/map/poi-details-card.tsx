import { useState } from 'react'
import { Clock3, MapPin, Sparkles, Star, X } from 'lucide-react'
import { summarizeOpeningHours } from '@/lib/opening-hours'
import { travelImage } from '@/lib/travel-images'
import type { Destination } from '@/types/domain'

export function PoiDetailsCard({ place, loading, error, onAdd, onClose, allowAdd = true }: {
  allowAdd?: boolean
  place?: Destination | null
  loading?: boolean
  error?: string
  onAdd: (place: Destination) => void
  onClose: () => void
}) {
  const [imgFailed, setImgFailed] = useState(false)
  if (!loading && !error && !place) return null
  const openingSummary = place ? summarizeOpeningHours(place.openingHours, place.openingHoursWeekly) : null
  const imageSrc = place && !imgFailed && place.image ? place.image : place ? travelImage(place.city) : undefined

  return (
    <section
      aria-label="Chi tiết địa điểm đang chọn"
      className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-xl backdrop-blur max-sm:fixed max-sm:bottom-3 max-sm:left-3 max-sm:right-3 max-sm:z-30 max-sm:mt-0"
    >
      {loading && <div role="status" className="p-4 text-sm text-slate-600">Đang tải chi tiết địa điểm…</div>}
      {error && <div role="alert" className="p-4 text-sm text-red-700">{error}</div>}
      {place && (
        <>
          <div className="flex gap-3 p-3">
            {imageSrc ? (
              <img
                src={imageSrc}
                alt={place.name}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-20 w-24 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <div className="grid h-20 w-24 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700">
                <MapPin size={25} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-bold text-[#172033]">{place.name}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{place.region || place.city}</p>
                </div>
                <button
                  type="button"
                  className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100"
                  aria-label="Đóng chi tiết địa điểm"
                  onClick={onClose}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                {place.rating !== undefined && (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                    <Star size={13} fill="currentColor" />
                    {place.rating.toFixed(1)}
                    {place.reviewCount !== undefined ? ` (${place.reviewCount})` : ''}
                  </span>
                )}
                {place.estimatedVisitDurationMinutes !== undefined && (
                  <span className="inline-flex items-center gap-1">
                    <Clock3 size={13} />
                    Khoảng {place.estimatedVisitDurationMinutes} phút
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Sparkles size={13} />
                  {place.category}
                </span>
              </div>
            </div>
          </div>
          {(place.description || openingSummary || place.price > 0) && (
            <div className="border-t border-slate-100 px-3 py-2.5 text-xs text-slate-600">
              {place.description && <p className="line-clamp-2 leading-5">{place.description}</p>}
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                {openingSummary && <span><strong>Giờ mở cửa:</strong> {openingSummary}</span>}
                {place.price > 0 && (
                  <span><strong>Giá tham khảo:</strong> {new Intl.NumberFormat('vi-VN').format(place.price)} ₫</span>
                )}
              </div>
            </div>
          )}
          {allowAdd && <div className="border-t border-slate-100 p-3">
            <button
              type="button"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-3 py-2 text-sm font-semibold text-white hover:bg-brand-navy-hover"
              onClick={() => onAdd(place)}
            >
              Thêm vào lịch trình
            </button>
          </div>}
        </>
      )}
    </section>
  )
}
