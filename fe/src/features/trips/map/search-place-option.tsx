import { Star } from 'lucide-react'
import type { MapPlacePoint } from '@/types/domain'

export function SearchPlaceOption({
  place,
  onSelect,
}: {
  place: MapPlacePoint
  onSelect: (place: MapPlacePoint) => void
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected="false"
      className="block w-full border-b border-slate-100 px-4 py-2.5 text-left last:border-b-0 hover:bg-slate-50"
      onMouseDown={event => event.preventDefault()}
      onClick={() => onSelect(place)}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold text-slate-800">{place.name}</span>
        {typeof place.rating === 'number' && place.rating > 0 && (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-amber-700">
            <Star size={11} fill="currentColor" />
            {place.rating.toFixed(1)}
          </span>
        )}
      </div>
      <span className="mt-0.5 block truncate text-xs text-slate-500">
        {[place.categoryName, place.address].filter(Boolean).join(' · ') || 'Điểm đến'}
      </span>
    </button>
  )
}
