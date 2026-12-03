import { Building2, MapPin, Star } from 'lucide-react'
import { Card, DetailLink, Picture } from '@/components/common'
import { seededHotelPhoto } from '@/lib/hotel-media'
import { travelImage } from '@/lib/travel-images'
import { currency } from '@/lib/utils'
import type { Hotel } from '@/types/domain'
import { hotelDisplayName, hotelLocation } from './hotel-display'

export function HotelImage({ hotel, className }: { hotel: Hotel; className?: string }) {
  const seededPhoto = seededHotelPhoto(hotel)
  const fallback = hotel.image || seededPhoto ? undefined : travelImage(hotel.city, 'hotel')
  const image = hotel.image ?? seededPhoto ?? fallback
  if (image) {
    return (
      <div className="group relative overflow-hidden">
        <Picture
          label={hotel.image || seededPhoto ? hotelDisplayName(hotel) : 'khu vực ' + hotel.city}
          src={image}
          className={className}
        />
      </div>
    )
  }
  return (
    <div
      role="img"
      aria-label={'Chưa có ảnh khách sạn ' + hotel.name}
      className={
        'relative flex aspect-[4/3] flex-col items-center justify-center gap-3 overflow-hidden bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 '
        + (className ?? '')
      }
    >
      <Building2 size={38} strokeWidth={1.3} />
      <span className="text-sm">Chưa có ảnh khách sạn</span>
    </div>
  )
}

export function HotelCard({ item, price, search = '' }: { item: Hotel; price: number; search?: string }) {
  return (
    <Card className="group overflow-hidden transition-shadow hover:shadow-md">
      <HotelImage hotel={item} />
      <div className="p-5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#1E3A5F]">{item.stars} sao</span>
          {item.rating && (
            <span className="flex items-center gap-1 text-sm text-amber-700">
              <Star size={14} fill="currentColor" />
              {item.rating}
            </span>
          )}
        </div>
        <h3 className="text-lg font-semibold text-slate-900">{hotelDisplayName(item)}</h3>
        <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
          <MapPin size={14} />
          {hotelLocation(item)}
        </p>
        <p className="mt-3 text-sm text-slate-600">{item.amenities.slice(0, 3).join(' · ')}</p>
        <div className="mt-4 flex items-end justify-between gap-2">
          <DetailLink to={'/hotels/' + item.id + search} />
          <div className="text-right">
            <span className="text-xs text-slate-500">Từ / đêm</span>
            <p className="font-semibold text-[#1E3A5F]">{currency(price)}</p>
          </div>
        </div>
      </div>
    </Card>
  )
}
