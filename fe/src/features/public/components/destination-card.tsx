import { MapPin } from 'lucide-react'
import { Card, DetailLink, Picture } from '@/components/common'
import { travelImage } from '@/lib/travel-images'
import { currency } from '@/lib/utils'
import type { Destination } from '@/types/domain'

export function DestinationCard({ item }: { item: Destination }) {
  return (
    <Card className="group overflow-hidden transition-shadow hover:shadow-md">
      <Picture label={item.name} src={item.image ?? travelImage(item.city)} fallbackSrc={travelImage(item.city)} />
      <div className="p-5">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#1E3A5F]">{item.category}</div>
        <h3 className="text-lg font-semibold text-slate-900">{item.name}</h3>
        <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
          <MapPin size={14} />
          {item.region}, {item.city}
        </p>
        <p className="mt-3 line-clamp-2 min-h-10 text-sm text-slate-600">{item.description}</p>
        <div className="mt-4 flex items-center justify-between">
          <DetailLink to={'/explore/' + item.id} />
          <span className="text-sm font-medium">{item.price ? currency(item.price) : 'Miễn phí'}</span>
        </div>
      </div>
    </Card>
  )
}
