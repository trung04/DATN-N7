import type { Itinerary, Stopover } from '@/types/domain'
import { stopOverlapsDay } from '../trip-schedule'

export function buildTripQuickChips(
  trip: Itinerary | null,
  stops: readonly Stopover[],
  activeDayKey: string,
  activeDayNumber: number,
  topCities?: readonly string[],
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
    const cities = topCities?.length ? topCities.slice(0, 3) : ['Đà Nẵng', 'Hội An', 'Huế']
    const days = [2, 2, 3]
    return cities.map((city, idx) => `Lập lịch ${city} ${days[idx] ?? 2} ngày`)
  }
  return [
    `Lập lịch ${trip.city} 1 ngày`,
    `Lập lịch ${trip.city} 2 ngày`,
    `Lập lịch ${trip.city} 3 ngày`,
  ]
}
