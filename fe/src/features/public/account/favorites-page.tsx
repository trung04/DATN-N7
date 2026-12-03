import { Link } from 'react-router'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useCatalog, useFavorites } from '@/hooks/data'
import { errorMessage } from '@/lib/utils'
import { DestinationCard, HotelCard } from '../catalog'

export function FavoritesPage() {
  const { data: favorites, isLoading, error } = useFavorites()
  const { data: catalog } = useCatalog()

  if (isLoading) return <LoadingState />
  if (error) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(error)} />
      </div>
    )
  }

  const destinations = catalog?.destinations.filter(item =>
    favorites?.some(favorite => favorite.targetType === 'PLACE' && favorite.targetId === item.id),
  ) ?? []
  const hotels = catalog?.hotels.filter(item =>
    favorites?.some(favorite => favorite.targetType === 'HOTEL' && favorite.targetId === item.id),
  ) ?? []

  return (
    <div className="container-app section-pad">
      <PageHeader
        title="Yêu thích"
        description="Những nơi bạn muốn quay lại khi lập kế hoạch."
      />
      {destinations.length + hotels.length ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {destinations.map(item => <DestinationCard key={item.id} item={item} />)}
          {hotels.map(hotel => (
            <HotelCard
              key={hotel.id}
              item={hotel}
              price={Math.min(
                ...(catalog?.rooms
                  .filter(room => room.hotelId === hotel.id)
                  .map(room => room.basePrice) ?? [0]),
              )}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title="Chưa có mục yêu thích"
          description="Khám phá địa điểm hoặc khách sạn rồi nhấn Lưu yêu thích."
          action={
            <Button asChild>
              <Link to="/explore">Khám phá ngay</Link>
            </Button>
          }
        />
      )}
    </div>
  )
}
