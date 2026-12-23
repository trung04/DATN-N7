import { useState } from 'react'
import { Link } from 'react-router'
import { MapPin, Star } from 'lucide-react'
import { Card } from '@/components/common'
import { travelImage } from '@/lib/travel-images'
import { currency } from '@/lib/utils'
import type { Destination } from '@/types/domain'
import { PlaceTaxonomyRows } from './place-taxonomy-rows'

export function DestinationCard({ item }: { item: Destination }) {
  const fallbackSrc = travelImage(item.city)
  const [imageFailed, setImageFailed] = useState(false)
  const imageSrc = !imageFailed && item.image ? item.image : fallbackSrc
  const categoryList = item.categories?.length
    ? item.categories.map(entry => entry.name)
    : item.category
      ? [item.category]
      : []
  const hasRating =
    typeof item.rating === 'number' && Number.isFinite(item.rating) && item.rating > 0

  return (
    <Link
      to={'/explore/' + item.id}
      aria-label={`Xem chi tiết ${item.name}`}
      className="group block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
    >
      <Card className="flex h-full flex-col overflow-hidden transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_20px_40px_-12px_rgba(30,58,95,0.14)]">
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
          <img
            src={imageSrc}
            alt={item.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => {
              if (!imageFailed && item.image) setImageFailed(true)
            }}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          {item.city && (
            <span className="absolute bottom-2.5 left-2.5 z-10 inline-flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-brand-navy shadow-sm backdrop-blur-xs">
              <MapPin size={12} className="shrink-0" />
              <span className="truncate">{item.city}</span>
            </span>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-3 p-4 sm:p-5">
          <div className="space-y-2 min-w-0">
            <h3 className="line-clamp-2 text-base font-bold leading-snug text-brand-navy group-hover:text-brand-navy-hover group-hover:underline">
              {item.name}
            </h3>

            <PlaceTaxonomyRows
              categories={categoryList}
              topics={item.tags ?? []}
              maxCategories={1}
              maxTopics={2}
            />

            {item.description && (
              <p className="line-clamp-2 text-xs leading-5 text-slate-600">
                {item.description}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
            {hasRating ? (
              <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                <Star size={12} className="text-amber-500" fill="currentColor" />
                <span className="tabular-nums">{item.rating!.toFixed(1)}</span>
                {typeof item.reviewCount === 'number' && item.reviewCount > 0 && (
                  <span className="font-normal text-slate-500">
                    ({item.reviewCount.toLocaleString('vi-VN')})
                  </span>
                )}
              </span>
            ) : (
              <span className="truncate text-slate-500">{item.region || item.city}</span>
            )}
            <span className="shrink-0 font-bold text-brand-navy tabular-nums">
              {item.price > 0 ? currency(item.price) : 'Miễn phí'}
            </span>
          </div>
        </div>
      </Card>
    </Link>
  )
}
