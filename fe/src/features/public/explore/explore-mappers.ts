import { formatPoiCategory, type ExplorePoiItem } from '@/features/ai-assistant/types'
import type { Destination, TravelRecommendation } from '@/types/domain'

export const SEMANTIC_QUERY_EXAMPLES = [
  'quán cà phê yên tĩnh ngắm biển',
  'hải sản tươi sống gần bãi biển',
  'chùa yên tĩnh ngắm cảnh đẹp',
]

export const QUICK_RECOMMENDATION_PREFS = [
  'Biển',
  'Ẩm thực',
  'Văn hóa',
  'Thiên nhiên',
  'Nghỉ dưỡng',
]

export function destinationToPoi(item: Destination): ExplorePoiItem {
  return {
    id: item.id,
    type: 'destination',
    name: item.name,
    city: item.city,
    address: item.region,
    category: formatPoiCategory(item.category, 'destination'),
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    rating: item.rating ?? null,
    reviewCount: item.reviewCount ?? 0,
    image: item.image ?? null,
    openingHours: item.openingHours ?? null,
    estimatedVisitDurationMinutes: item.estimatedVisitDurationMinutes ?? null,
    price: item.price,
    description: item.description,
    reason: item.aiReason ?? undefined,
    tags: item.tags,
  }
}

export function recommendationToPoi(item: TravelRecommendation): ExplorePoiItem {
  return {
    id: item.id,
    type: item.type,
    name: item.name,
    city: item.city,
    address: item.address ?? null,
    category: formatPoiCategory(item.category, item.type),
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    rating: item.rating ?? null,
    reviewCount: item.reviewCount ?? 0,
    image: item.image ?? null,
    openingHours: item.openingHours ?? null,
    bestVisitTimes: item.bestVisitTimes ?? [],
    estimatedVisitDurationMinutes: item.estimatedVisitDurationMinutes ?? null,
    price: item.price,
    description: item.description,
    reason: item.reason,
    tags: item.tags,
    rawRecommendation: item,
  }
}
