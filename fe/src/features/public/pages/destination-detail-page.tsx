import { Link, useParams } from 'react-router'
import { Clock3, Hourglass, Layers, MapPin, Star, Tag } from 'lucide-react'
import { AppErrorBoundary } from '@/app/error-boundary'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { BackLink } from '@/components/shared/back-link'
import { Button } from '@/components/ui/button'
import { usePublicPlace } from '@/hooks/data'
import { errorMessage } from '@/lib/utils'
import { AddDestinationToTrip } from '../components/add-destination-to-trip'
import { FavoriteButton } from '../components/favorite-button'
import { PlaceCommunityReviews } from '../components/place-community-reviews'
import { PlaceDirectionsAction } from '../components/place-directions-action'
import { PlacePhotoGallery } from '../components/place-photo-gallery'
import { PlaceReferencePricesCard } from '../components/place-reference-prices-card'
import { SimilarPlacesSection } from '../components/similar-places-section'
import { DestinationMap } from '../destination-map'
import { OpeningHoursList } from '../place-detail-sections'

function formatVisitDuration(minutes?: number): string | null {
  if (!minutes || minutes <= 0) return null
  if (minutes < 60) return `Khoảng ${minutes} phút`
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  return remainder > 0
    ? `Khoảng ${hours} giờ ${remainder} phút`
    : `Khoảng ${hours} giờ`
}

export function DestinationDetailPage() {
  const { id } = useParams()
  const { data: item, isLoading, error } = usePublicPlace(id)

  if (isLoading) return <LoadingState />
  if (error) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(error)} />
      </div>
    )
  }
  if (!item) {
    return (
      <div className="container-app section-pad">
        <EmptyState
          title="Không tìm thấy địa điểm"
          action={
            <Button asChild>
              <Link to="/explore">Về Khám phá</Link>
            </Button>
          }
        />
      </div>
    )
  }

  const categories = item.categories?.length
    ? item.categories.map(entry => entry.name).filter(Boolean)
    : item.category
      ? [item.category]
      : []
  const topics = item.tags ?? []
  const durationLabel = formatVisitDuration(item.estimatedVisitDurationMinutes)
  const hasRating =
    typeof item.rating === 'number' && Number.isFinite(item.rating) && item.rating > 0

  return (
    <div className="container-app section-pad space-y-8">
      <BackLink to="/explore" className="font-normal">
        Khám phá
      </BackLink>

      {/* Main header + Tripadvisor photo mosaic + Details & Reference Prices */}
      <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              {item.city && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1E3A5F] px-3 py-1 text-xs font-bold text-white">
                  <MapPin size={12} />
                  <span>{item.city}</span>
                </span>
              )}
              {hasRating && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900">
                  <Star size={13} className="text-amber-500" fill="currentColor" />
                  <span className="tabular-nums">{item.rating!.toFixed(1)}</span>
                  {typeof item.reviewCount === 'number' && item.reviewCount > 0 && (
                    <span className="font-normal text-slate-500">
                      ({item.reviewCount.toLocaleString('vi-VN')} đánh giá)
                    </span>
                  )}
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {item.name}
            </h1>

            <p className="flex items-center gap-1.5 text-sm text-slate-500">
              <MapPin size={14} className="shrink-0" />
              <span>
                {item.region && item.region !== item.city
                  ? `${item.region}, ${item.city}`
                  : item.city}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <AddDestinationToTrip place={item} />
            <FavoriteButton id={item.id} targetType="PLACE" />
          </div>
        </div>

        <PlaceDirectionsAction placeId={item.id} lat={item.lat} lng={item.lng} />

        <PlacePhotoGallery
          name={item.name}
          city={item.city}
          primaryImage={item.image}
          images={item.images}
        />

        <div className="grid gap-6 pt-2 lg:grid-cols-[1.25fr_0.75fr]">
          <div className="min-w-0 space-y-6">
            {(categories.length > 0 || topics.length > 0) && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                {categories.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <Layers size={13} />
                      <span>Loại hình</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {categories.map(category => (
                        <span
                          key={category}
                          className="rounded-full bg-[#1E3A5F] px-3 py-1 text-xs font-semibold text-white"
                        >
                          {category}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {topics.length > 0 && (
                  <div
                    className={
                      'space-y-2 ' +
                      (categories.length > 0 ? 'border-t border-slate-200 pt-3' : '')
                    }
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <Tag size={13} />
                      <span>Chủ đề nổi bật</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {topics.map(topic => (
                        <span
                          key={topic}
                          className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700"
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {item.description && (
              <div className="space-y-2">
                <h2 className="text-lg font-semibold text-[#1E3A5F]">
                  Giới thiệu địa điểm
                </h2>
                <p className="leading-7 text-slate-700">{item.description}</p>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-1">
              <div>
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <Clock3 size={14} className="text-[#1E3A5F]" />
                  <span>Giờ hoạt động</span>
                </h3>
                <OpeningHoursList
                  display={item.openingHours}
                  weekly={item.openingHoursWeekly}
                />
              </div>

              {durationLabel && (
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 text-sm">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <Hourglass size={13} className="text-[#1E3A5F]" />
                    <span>Thời lượng tham quan gợi ý</span>
                  </div>
                  <p className="mt-1 font-medium text-slate-900">{durationLabel}</p>
                </div>
              )}
            </div>
          </div>

          <PlaceReferencePricesCard
            referencePrices={item.referencePrices}
            fallbackPrice={item.price}
          />
        </div>
      </section>

      {/* Full-width Map section */}
      <section aria-label="Vị trí trên bản đồ" className="space-y-4">
        <h2 className="text-2xl font-semibold text-[#1E3A5F]">Vị trí trên bản đồ</h2>
        <AppErrorBoundary compact title="Không thể hiển thị bản đồ">
          <DestinationMap place={item} embedded />
        </AppErrorBoundary>
      </section>

      {/* Full Community Reviews section */}
      <PlaceCommunityReviews
        placeId={item.id}
        fallbackAverageRating={item.rating}
        fallbackReviewCount={item.reviewCount}
      />

      {/* Similar Places section */}
      <SimilarPlacesSection placeId={item.id} />
    </div>
  )
}
