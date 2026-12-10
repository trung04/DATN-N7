import { useEffect } from 'react'
import { Link, useParams } from 'react-router'
import { AppErrorBoundary } from '@/app/error-boundary'
import { EmptyState, ErrorState, LoadingState, Picture } from '@/components/common'
import { BackLink } from '@/components/shared/back-link'
import { Button } from '@/components/ui/button'
import { usePublicPlace } from '@/hooks/data'
import { travelImage } from '@/lib/travel-images'
import { currency, errorMessage } from '@/lib/utils'
import { repo } from '@/services'
import { useSession } from '@/stores/session'
import { AddDestinationToTrip } from '../components/add-destination-to-trip'
import { FavoriteButton } from '../components/favorite-button'
import { DestinationMap } from '../destination-map'
import { OpeningHoursList, PlaceReviewsSlide } from '../place-detail-sections'

export function DestinationDetailPage() {
  const { id } = useParams()
  const user = useSession(s => s.user)
  const { data: item, isLoading, error } = usePublicPlace(id)

  useEffect(() => {
    if (!item?.id || user?.role !== 'tourist') return
    void repo.recordRecommendationInteraction(item.id, 'view').catch(() => undefined)
  }, [item?.id, user?.role])
  if (isLoading) return <LoadingState />
  if (error) return <div className="container-app section-pad"><ErrorState message={errorMessage(error)} /></div>
  if (!item) {
    return (
      <div className="container-app section-pad">
        <EmptyState title="Không tìm thấy địa điểm" action={<Button asChild><Link to="/explore">Về Khám phá</Link></Button>} />
      </div>
    )
  }

  return (
    <div className="container-app section-pad">
      <BackLink to="/explore" className="font-normal">Khám phá</BackLink>
      <div className="mt-5 grid gap-8 lg:grid-cols-[1.2fr_.8fr]">
        <Picture label={item.name} src={item.image ?? travelImage(item.city)} fallbackSrc={travelImage(item.city)} className="rounded-xl" />
        <div>
          <span className="text-sm font-semibold text-[#1E3A5F]">{item.category}</span>
          <h1 className="mt-2 text-3xl font-semibold">{item.name}</h1>
          <p className="mt-2 text-slate-500">{item.region}, {item.city}</p>
          <p className="mt-6 leading-7 text-slate-700">{item.description}</p>
          <dl className="mt-6 grid gap-4 text-sm">
            <div>
              <dt className="font-semibold text-slate-900">Giờ hoạt động</dt>
              <dd className="text-slate-600">
                <OpeningHoursList display={item.openingHours} weekly={item.openingHoursWeekly} />
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-900">Giá tham khảo</dt>
              <dd className="mt-1 text-slate-600">{item.price ? currency(item.price) : 'Miễn phí'}</dd>
            </div>
          </dl>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <AddDestinationToTrip place={item} />
            <FavoriteButton id={item.id} targetType="PLACE" />
          </div>
        </div>
      </div>
      <section className="mt-10">
        <h2 className="mb-4 text-2xl font-semibold text-[#1E3A5F]">Vị trí &amp; Đánh giá</h2>
        <div className="grid gap-6 lg:grid-cols-[7fr_3fr]">
          <AppErrorBoundary compact title="Không thể hiển thị bản đồ">
            <DestinationMap place={item} embedded />
          </AppErrorBoundary>
          <PlaceReviewsSlide
            placeId={item.id}
            averageRating={item.rating}
            reviewCount={item.reviewCount}
          />
        </div>
      </section>
    </div>
  )
}
