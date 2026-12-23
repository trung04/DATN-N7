import { Link } from 'react-router'
import { Building2, MapPin, Star } from 'lucide-react'
import { Card, Picture } from '@/components/common'
import { seededHotelPhoto } from '@/lib/hotel-media'
import { formatRatingScore, ratingLabel } from '@/lib/rating-display'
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
      <div className="relative overflow-hidden">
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
        'relative flex aspect-[16/10] flex-col items-center justify-center gap-3 overflow-hidden bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 '
        + (className ?? '')
      }
    >
      <Building2 size={38} strokeWidth={1.3} />
      <span className="text-sm">Chưa có ảnh khách sạn</span>
    </div>
  )
}

export function HotelCard({ item, price, search = '' }: { item: Hotel; price: number; search?: string }) {
  const name = hotelDisplayName(item)
  const starCount = Math.max(0, Math.min(5, Math.round(item.stars || 0)))
  const hasRating = typeof item.rating === 'number' && Number.isFinite(item.rating) && item.rating > 0
  return (
    <Link
      to={'/hotels/' + item.id + search}
      aria-label={`Xem chi tiết ${name}`}
      className="group block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
    >
      <Card className="flex h-full flex-col overflow-hidden transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_20px_40px_-12px_rgba(30,58,95,0.14)]">
        <HotelImage hotel={item} className="aspect-[4/3]" />
        <div className="flex flex-1 flex-col justify-between gap-3 p-4 sm:p-5">
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Hạng</div>
                <div
                  className="mt-0.5 flex items-center gap-0.5"
                  aria-label={`Khách sạn hạng ${starCount} sao`}
                  title={`Khách sạn hạng ${starCount} sao`}
                >
                  {Array.from({ length: starCount }, (_, idx) => (
                    <Star key={idx} size={13} fill="currentColor" className="text-brand-amber" />
                  ))}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Điểm đánh giá</div>
                {hasRating ? (
                  <div className="mt-0.5 inline-flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600">{ratingLabel(item.rating!)}</span>
                    <span className="rounded-md bg-brand-navy px-1.5 py-0.5 text-xs font-bold text-white tabular-nums">
                      {formatRatingScore(item.rating!)}
                    </span>
                  </div>
                ) : (
                  <div className="mt-0.5 text-[11px] font-medium text-slate-400">Chưa có đánh giá</div>
                )}
              </div>
            </div>
            <h3 className="line-clamp-2 text-base font-bold leading-snug text-brand-navy group-hover:text-brand-navy-hover group-hover:underline">
              {name}
            </h3>
            <p className="flex items-center gap-1 text-xs text-slate-500">
              <MapPin size={13} className="shrink-0 text-slate-400" />
              <span className="truncate">{hotelLocation(item)}</span>
            </p>
            <p className="line-clamp-1 text-xs text-slate-600">{item.amenities.slice(0, 3).join(' · ')}</p>
          </div>
          <div className="flex items-baseline justify-between gap-1.5 border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-500">Giá từ / đêm</span>
            <p className="text-base font-bold text-brand-navy tabular-nums">{currency(price)}</p>
          </div>
        </div>
      </Card>
    </Link>
  )
}
