import { useState, type ReactNode } from 'react'
import { MapPin, Star, X } from 'lucide-react'

export interface MapPoiHoverCardProps {
  name: string
  categoryLabel: string
  imageSrc?: string | null
  fallbackImageSrc?: string | null
  badgeText?: string | number
  rating?: number | null
  reviewCount?: number | null
  subtitle?: string
  position: { x: number; y: number }
  footerLeft?: ReactNode
  footerRight?: ReactNode
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  onClose: () => void
}

export function MapPoiHoverCard({
  name,
  categoryLabel,
  imageSrc,
  fallbackImageSrc,
  badgeText,
  rating,
  reviewCount,
  subtitle,
  position,
  footerLeft,
  footerRight,
  onMouseEnter,
  onMouseLeave,
  onClose,
}: MapPoiHoverCardProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const resolvedSrc = imageSrc && imageSrc !== failedSrc ? imageSrc : fallbackImageSrc

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      className="absolute z-30 -translate-x-1/2 -translate-y-full pb-3"
    >
      <div
        role="dialog"
        aria-label={`Thông tin nhanh ${name}`}
        className="w-[264px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex gap-2.5 p-2.5">
          <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100">
            {resolvedSrc ? (
              <img
                src={resolvedSrc}
                alt={name}
                referrerPolicy="no-referrer"
                onError={() => { if (imageSrc) setFailedSrc(imageSrc) }}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-slate-400">
                <MapPin size={18} aria-hidden="true" />
              </div>
            )}
            {badgeText !== undefined && (
              <span className="absolute left-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1E3A5F] px-1 text-[10px] font-bold text-white">
                {badgeText}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-1">
              <p className="line-clamp-2 text-xs font-bold leading-snug text-slate-900">
                {name}
              </p>
              <button
                type="button"
                aria-label="Đóng thẻ xem nhanh"
                onClick={onClose}
                className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-0.5 truncate text-[11px] font-medium text-[#1E3A5F]">
              {categoryLabel}
            </p>
            {typeof rating === 'number' && rating > 0 && (
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600">
                <Star size={11} className="text-amber-500" fill="currentColor" aria-hidden="true" />
                <span className="font-semibold text-slate-900">{rating.toFixed(1)}</span>
                {typeof reviewCount === 'number' && reviewCount > 0 && (
                  <span>({reviewCount.toLocaleString('vi-VN')})</span>
                )}
              </p>
            )}
            {subtitle && (
              <p className="mt-0.5 truncate text-[11px] text-slate-500">{subtitle}</p>
            )}
          </div>
        </div>

        {(footerLeft || footerRight) && (
          <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-2.5 py-2">
            <div className="min-w-0 truncate text-[11px] text-slate-500">{footerLeft}</div>
            <div className="shrink-0">{footerRight}</div>
          </div>
        )}
      </div>
    </div>
  )
}
