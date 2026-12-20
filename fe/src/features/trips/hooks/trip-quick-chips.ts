import type { Itinerary, Stopover } from '@/types/domain'
import { stopOverlapsDay } from '../trip-schedule'

export function buildTripQuickChips(
  trip: Itinerary | null,
  stops: readonly Stopover[],
  activeDayKey: string,
  activeDayNumber: number,
): string[] {
  if (!trip) return []
  const firstCatalogStop = stops.find(stop => stop.placeId && stopOverlapsDay(stop, activeDayKey))
  if (firstCatalogStop) {
    return [
      `Bỏ ${firstCatalogStop.name} ở ngày ${activeDayNumber}`,
      `Đổi ${firstCatalogStop.name} sang quán hải sản`,
      `Ngày ${activeDayNumber} tối đa 2 điểm`,
      'Hoàn tác thay đổi vừa rồi',
    ]
  }
  if (stops.some(stop => stop.placeId)) {
    return [
      `Ngày ${activeDayNumber} tối đa 2 điểm`,
      `Ngày ${activeDayNumber} từ 08:30 đến 17:00`,
      'Không đi bảo tàng',
      'Hoàn tác thay đổi vừa rồi',
    ]
  }
  if (!trip.city.trim()) {
    return [
      'Lập lịch Đà Nẵng 2 ngày',
      'Lập lịch Hội An 2 ngày',
      'Lập lịch Huế 3 ngày',
    ]
  }
  return [
    `Lập lịch ${trip.city} 1 ngày`,
    `Lập lịch ${trip.city} 2 ngày`,
    `Lập lịch ${trip.city} 3 ngày`,
  ]
}
