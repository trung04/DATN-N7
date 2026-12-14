import { useSimilarPlaces } from '@/hooks/data'
import { DestinationCard } from './destination-card'

interface SimilarPlacesSectionProps {
  placeId: string
}

export function SimilarPlacesSection({ placeId }: SimilarPlacesSectionProps) {
  const similarQuery = useSimilarPlaces(placeId, 4)
  const items = similarQuery.data ?? []

  if (similarQuery.isLoading || similarQuery.error || !items.length) {
    return null
  }

  return (
    <section aria-label="Địa điểm tương tự" className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold text-[#1E3A5F]">Địa điểm tương tự</h2>
        <p className="mt-1 text-sm text-slate-500">
          Gợi ý những điểm đến cùng khu vực hoặc có chủ đề tương đồng.
        </p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(place => (
          <DestinationCard key={place.id} item={place} />
        ))}
      </div>
    </section>
  )
}
