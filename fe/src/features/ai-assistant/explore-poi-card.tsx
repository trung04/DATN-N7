import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Heart,
  LocateFixed,
  MapPin,
  Plus,
  Sparkles,
  Star,
} from 'lucide-react'
import { AddDestinationToTrip } from '@/features/public/components/add-destination-to-trip'
import { PlaceTaxonomyRows } from '@/features/public/components/place-taxonomy-rows'
import { hasValidCoordinates } from '@/lib/coordinates'
import { travelImage } from '@/lib/travel-images'
import { currency, errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'
import { formatPoiCategory, type ExplorePoiItem } from './types'

interface Props {
  index: number
  item: ExplorePoiItem
  layout?: 'grid' | 'row'
  active?: boolean
  saved?: boolean
  eagerImage?: boolean
  selectedForPlanner?: boolean
  showPlannerSelect?: boolean
  onSelect?: (item: ExplorePoiItem) => void
  onHover?: (id: string | null) => void
  onTogglePlannerSelect?: (item: ExplorePoiItem) => void
}

export function ExplorePoiCard({
  index,
  item,
  layout = 'row',
  active = false,
  saved = false,
  eagerImage = false,
  selectedForPlanner = false,
  showPlannerSelect = false,
  onSelect,
  onHover,
  onTogglePlannerSelect,
}: Props) {
  const user = useSession(s => s.user)
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [favError, setFavError] = useState('')
  const [primaryImageFailed, setPrimaryImageFailed] = useState(false)
  const [fallbackImageFailed, setFallbackImageFailed] = useState(false)

  const targetType = item.type === 'hotel' ? 'HOTEL' : 'PLACE'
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
  const categoryList = item.categories?.length
    ? item.categories
    : [formatPoiCategory(item.category, item.type)]
  const isGrid = layout === 'grid'
  const hasRating =
    typeof item.rating === 'number' && Number.isFinite(item.rating) && item.rating > 0
  const formattedIndex = String(index + 1).padStart(2, '0')

  const openDetail = () => {
    navigate(detailPath)
  }

  const toggleFavorite = async () => {
    if (!user || user.role !== 'tourist') {
      navigate(
        '/dang-nhap?returnTo=' + encodeURIComponent(location.pathname + location.search),
      )
      return
    }
    setFavError('')
    try {
      await api.toggleMyFavorite(targetType, item.id)
      await queryClient.invalidateQueries({ queryKey: queryKeys.favorites(user.id) })
    } catch (error) {
      setFavError(errorMessage(error))
    }
  }

  return (
    <article
      role="link"
      tabIndex={0}
      aria-label={`Xem chi tiết ${item.name}`}
      data-poi-id={item.id}
      onClick={openDetail}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          openDetail()
        }
      }}
      onMouseEnter={() => onHover?.(item.id)}
      onMouseLeave={() => onHover?.(null)}
      className={
        'group flex cursor-pointer flex-col overflow-hidden rounded-2xl border bg-white transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy ' +
        (isGrid ? 'h-full p-3 ' : 'p-3.5 ') +
        (active
          ? 'border-brand-navy shadow-md ring-2 ring-brand-navy/20'
          : 'border-slate-200 hover:border-slate-300 hover:shadow-[0_12px_32px_-12px_rgba(15,23,42,0.12)]')
      }
    >
      <div
        className={
          isGrid
            ? 'flex h-full flex-col gap-3'
            : 'grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]'
        }
      >
        <div
          className={
            'relative w-full min-w-0 max-w-full overflow-hidden rounded-xl bg-slate-100 ' +
            (isGrid
              ? 'aspect-[16/10] shrink-0'
              : 'aspect-[4/3] sm:aspect-auto sm:h-full sm:min-h-[164px]')
          }
        >
          {imageSrc ? (
            <img
              src={imageSrc}
              alt={item.name}
              loading={eagerImage ? 'eager' : 'lazy'}
              fetchPriority={eagerImage ? 'high' : undefined}
              decoding="async"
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

          {item.city && (
            <span className="absolute bottom-2.5 left-2.5 z-10 inline-flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-brand-navy shadow-sm backdrop-blur-xs">
              <MapPin size={12} className="shrink-0 text-brand-teal" />
              <span className="truncate">{item.city}</span>
            </span>
          )}

          <button
            type="button"
            aria-label={saved ? `Bỏ yêu thích ${item.name}` : `Lưu yêu thích ${item.name}`}
            onClick={event => {
              event.stopPropagation()
              void toggleFavorite()
            }}
            className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-sm transition hover:scale-105 hover:text-rose-600"
          >
            <Heart
              size={16}
              className={saved ? 'text-rose-600' : ''}
              fill={saved ? 'currentColor' : 'none'}
            />
          </button>
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
          <div className="space-y-2 min-w-0">
            <div className="flex items-baseline justify-between gap-2 pb-0.5">
              <span className="text-xl font-extrabold leading-none tracking-tight text-brand-navy tabular-nums">
                {formattedIndex}
              </span>
              {item.price !== null && (
                <span className="shrink-0 text-xs font-bold text-brand-navy tabular-nums">
                  {item.price > 0 ? currency(item.price) : 'Miễn phí'}
                </span>
              )}
            </div>

            <h3 className="line-clamp-2 text-base font-bold leading-snug text-brand-navy group-hover:text-brand-navy-hover group-hover:underline">
              {item.name}
            </h3>

            {(hasRating || item.address) && (
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500">
                {hasRating && (
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                    <Star size={12} className="text-amber-500" fill="currentColor" />
                    <span className="tabular-nums">{item.rating!.toFixed(1)}</span>
                    {typeof item.reviewCount === 'number' && item.reviewCount > 0 && (
                      <span className="font-normal text-slate-500">
                        ({item.reviewCount.toLocaleString('vi-VN')})
                      </span>
                    )}
                  </span>
                )}
                {hasRating && item.address && <span>·</span>}
                {item.address && (
                  <span className="min-w-0 truncate">{item.address}</span>
                )}
              </div>
            )}

            <PlaceTaxonomyRows
              categories={categoryList}
              topics={item.tags ?? []}
              maxCategories={isGrid ? 2 : 3}
              maxTopics={isGrid ? 3 : 4}
            />

            {item.reason?.trim() && (
              <p className="inline-flex max-w-full items-start gap-1.5 rounded-lg bg-brand-teal-soft px-2.5 py-1.5 text-[11px] font-medium leading-4 text-brand-teal">
                <Sparkles size={12} className="mt-0.5 shrink-0" />
                <span className="line-clamp-2">{item.reason}</span>
              </p>
            )}

            {favError && (
              <p role="alert" className="text-xs text-red-600">
                {favError}
              </p>
            )}
          </div>

          <div className={
            'flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5 ' +
            (showPlannerSelect ? 'flex-wrap' : 'flex-nowrap')
          }>
            <div className={
              'flex min-w-0 items-center gap-1.5 ' +
              (showPlannerSelect ? 'flex-wrap' : 'flex-nowrap')
            }>
              {showPlannerSelect && canPlan && onTogglePlannerSelect && (
                <button
                  type="button"
                  aria-pressed={selectedForPlanner}
                  onClick={event => {
                    event.stopPropagation()
                    onTogglePlannerSelect(item)
                  }}
                  className={
                    'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-1 text-[11px] font-medium transition ' +
                    (selectedForPlanner
                      ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]')
                  }
                >
                  {selectedForPlanner && <Check size={11} />}
                  {selectedForPlanner ? 'Đã chọn lập lịch' : '+ Chọn lập lịch'}
                </button>
              )}

              {hasCoords && onSelect && (
                <button
                  type="button"
                  aria-label="Định vị trên bản đồ"
                  title="Định vị trên bản đồ"
                  aria-pressed={active}
                  onClick={event => {
                    event.stopPropagation()
                    onSelect(item)
                  }}
                  className={
                    'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition ' +
                    (active
                      ? 'border-brand-navy bg-brand-navy text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy hover:bg-brand-navy-soft hover:text-brand-navy')
                  }
                >
                  <LocateFixed size={14} />
                </button>
              )}
            </div>

            {canPlan && (
              <AddDestinationToTrip
                place={{
                  id: item.id,
                  name: item.name,
                  city: item.city,
                  region: item.address ?? item.city,
                }}
                label="Vào chuyến đi"
                icon={<Plus size={13} />}
                stopPropagation
                className="inline-flex h-8 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-brand-navy transition hover:border-brand-navy hover:bg-brand-navy hover:text-white group-hover:border-brand-navy group-hover:bg-brand-navy group-hover:text-white"
              />
            )}
          </div>
        </div>
      </div>
    </article>
  )
}
