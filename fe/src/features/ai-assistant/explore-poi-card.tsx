import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Heart, LocateFixed, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFavorites } from '@/hooks/data'
import { travelImage } from '@/lib/travel-images'
import { hasValidCoordinates } from '@/lib/coordinates'
import { currency, errorMessage } from '@/lib/utils'
import { isMock, repo } from '@/services'
import { api } from '@/services/api/client'
import { useSession } from '@/stores/session'
import type { ExplorePoiItem } from './types'

interface Props {
  index: number
  item: ExplorePoiItem
  active?: boolean
  selectedForPlanner?: boolean
  showPlannerSelect?: boolean
  onSelect?: (item: ExplorePoiItem) => void
  onHover?: (id: string | null) => void
  onTogglePlannerSelect?: (item: ExplorePoiItem) => void
}

function RatingDots({ rating, reviewCount }: { rating?: number | null; reviewCount?: number }) {
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) return null
  const filled = Math.round(Math.min(5, Math.max(0, rating)))
  return (
    <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
      <span className="font-semibold text-slate-900">{rating.toFixed(1)}</span>
      <span className="flex items-center gap-0.5" aria-label={`Đánh giá ${rating.toFixed(1)} trên 5`}>
        {Array.from({ length: 5 }, (_, idx) => (
          <span
            key={idx}
            className={
              'h-2.5 w-2.5 rounded-full ' +
              (idx < filled ? 'bg-[#1E3A5F]' : 'border border-[#1E3A5F]/40 bg-white')
            }
          />
        ))}
      </span>
      {typeof reviewCount === 'number' && reviewCount > 0 && (
        <span className="text-slate-500">({reviewCount.toLocaleString('vi-VN')})</span>
      )}
    </div>
  )
}

export function ExplorePoiCard({
  index,
  item,
  active = false,
  selectedForPlanner = false,
  showPlannerSelect = false,
  onSelect,
  onHover,
  onTogglePlannerSelect,
}: Props) {
  const user = useSession(s => s.user)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: favorites } = useFavorites()
  const [favError, setFavError] = useState('')
  const [primaryImageFailed, setPrimaryImageFailed] = useState(false)
  const [fallbackImageFailed, setFallbackImageFailed] = useState(false)

  const targetType = item.type === 'hotel' ? 'HOTEL' : 'PLACE'
  const saved =
    favorites?.some(
      favorite => favorite.targetId === item.id && favorite.targetType === targetType,
    ) ?? false
  const fallbackSrc = travelImage(item.city, item.type)
  const imageSrc =
    !primaryImageFailed && item.image
      ? item.image
      : !fallbackImageFailed && fallbackSrc
        ? fallbackSrc
        : null
  const detailPath = item.type === 'hotel' ? `/hotels/${item.id}` : `/explore/${item.id}`
  const hasCoords = hasValidCoordinates(item.lat ?? undefined, item.lng ?? undefined)
  const canPlan = item.type !== 'hotel'

  const toggleFavorite = async () => {
    if (!user || user.role !== 'tourist') {
      navigate('/dang-nhap?returnTo=' + encodeURIComponent(window.location.pathname + window.location.search))
      return
    }
    setFavError('')
    try {
      if (isMock) await repo.toggleFavorite(user.id, item.id)
      else await api.toggleMyFavorite(targetType, item.id)
      await queryClient.invalidateQueries({ queryKey: ['favorites', user.id] })
    } catch (error) {
      setFavError(errorMessage(error))
    }
  }

  return (
    <article
      data-poi-id={item.id}
      onMouseEnter={() => onHover?.(item.id)}
      onMouseLeave={() => onHover?.(null)}
      onClick={() => onSelect?.(item)}
      className={
        'group cursor-pointer rounded-2xl border bg-white p-3.5 transition-all ' +
        (active
          ? 'border-[#1E3A5F] ring-2 ring-[#1E3A5F]/20 shadow-md'
          : 'border-slate-200 hover:border-slate-300 hover:shadow-sm')
      }
    >
      <div className="grid gap-4 sm:grid-cols-[190px_minmax(0,1fr)]">
        <div className="relative aspect-[4/3] w-full min-w-0 max-w-full overflow-hidden rounded-xl bg-slate-100 sm:aspect-auto sm:h-full sm:min-h-[156px]">
          {imageSrc ? (
            <img
              src={imageSrc}
              alt={item.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => {
                if (!primaryImageFailed && item.image) setPrimaryImageFailed(true)
                else setFallbackImageFailed(true)
              }}
              className="absolute inset-0 block h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-slate-400">
              <MapPin size={28} />
            </div>
          )}
          <button
            type="button"
            aria-label={saved ? `Bỏ yêu thích ${item.name}` : `Lưu yêu thích ${item.name}`}
            onClick={event => {
              event.stopPropagation()
              void toggleFavorite()
            }}
            className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-sm transition hover:scale-105 hover:text-rose-600"
          >
            <Heart
              size={16}
              className={saved ? 'text-rose-600' : ''}
              fill={saved ? 'currentColor' : 'none'}
            />
          </button>
          <span className="absolute left-2.5 top-2.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#1E3A5F] px-1.5 text-xs font-bold text-white shadow-sm">
            {index + 1}
          </span>
        </div>

        <div className="flex min-w-0 flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-bold leading-snug text-slate-900">
                {index + 1}. {item.name}
              </h3>
              {item.price !== null && (
                <span className="shrink-0 text-xs font-semibold text-[#1E3A5F]">
                  {item.price > 0 ? currency(item.price) : 'Miễn phí'}
                </span>
              )}
            </div>

            <RatingDots rating={item.rating} reviewCount={item.reviewCount} />

            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
              {item.category && <span className="font-medium text-slate-700">{item.category}</span>}
              {item.category && <span>·</span>}
              <span className="inline-flex items-center gap-1 truncate">
                <MapPin size={12} className="shrink-0" />
                {item.address && item.address !== item.city
                  ? `${item.address}, ${item.city}`
                  : item.city}
              </span>
            </p>

            {(item.reason || item.description) && (
              <div className="mt-2.5">
                {item.reason ? (
                  <p className="line-clamp-3 rounded-lg border border-[#D7E3EE] bg-[#EAF0F6]/75 px-2.5 py-1.5 text-xs leading-5 text-slate-800">
                    {item.reason}
                  </p>
                ) : (
                  <p className="line-clamp-3 text-xs leading-5 text-slate-600">
                    {item.description}
                  </p>
                )}
              </div>
            )}

            {favError && (
              <p role="alert" className="mt-1.5 text-xs text-red-600">
                {favError}
              </p>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {showPlannerSelect && canPlan && onTogglePlannerSelect && (
                <button
                  type="button"
                  aria-pressed={selectedForPlanner}
                  onClick={event => {
                    event.stopPropagation()
                    onTogglePlannerSelect(item)
                  }}
                  className={
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ' +
                    (selectedForPlanner
                      ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]')
                  }
                >
                  {selectedForPlanner && <Check size={12} />}
                  {selectedForPlanner ? 'Đã chọn lập lịch' : '+ Chọn lập lịch'}
                </button>
              )}

              {hasCoords && onSelect && (
                <button
                  type="button"
                  onClick={event => {
                    event.stopPropagation()
                    onSelect(item)
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
                >
                  <LocateFixed size={12} />
                  Trên bản đồ
                </button>
              )}
            </div>

            <Button
              asChild
              size="sm"
              variant="secondary"
              className="rounded-full border-slate-300 px-4 text-xs font-semibold"
              onClick={event => event.stopPropagation()}
            >
              <Link to={detailPath}>Xem chi tiết</Link>
            </Button>
          </div>
        </div>
      </div>
    </article>
  )
}
