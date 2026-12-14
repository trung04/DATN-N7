import type { SuggestedChatAction, TravelRecommendation } from '@/types/domain'

export interface TripAnswerEntry {
  key: string
  label: string
  value: string
  custom?: boolean
}

export interface TripAnswersHandle {
  clear: () => void
  remove: (key: string) => void
}

export interface AssistantMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: number
  degraded?: boolean
  error?: boolean
  suggestedActions?: SuggestedChatAction[]
  resultTurnId?: string
  resultLabel?: string
  resultCount?: number
}

export interface ExploreResultTurn {
  id: string
  query: string
  message: string
  pois: TravelRecommendation[]
  degraded: boolean
}

export interface ExplorePoiItem {
  id: string
  type: 'destination' | 'hotel' | 'restaurant'
  name: string
  city: string
  address?: string | null
  category?: string | null
  categories?: string[]
  lat?: number | null
  lng?: number | null
  rating?: number | null
  reviewCount?: number
  image?: string | null
  openingHours?: string | null
  bestVisitTimes?: string[]
  estimatedVisitDurationMinutes?: number | null
  price: number | null
  description: string
  reason?: string
  tags?: string[]
  rawRecommendation?: TravelRecommendation
}

const CATEGORY_LABELS: Record<string, string> = {
  ATTRACTION: 'Điểm tham quan',
  RESTAURANT: 'Nhà hàng',
  HOTEL: 'Khách sạn',
}

export function formatPoiCategory(
  category?: string | null,
  type?: ExplorePoiItem['type'],
): string {
  const trimmed = category?.trim()
  if (trimmed) {
    return CATEGORY_LABELS[trimmed.toUpperCase()] ?? trimmed
  }
  if (type === 'hotel') return 'Khách sạn'
  if (type === 'restaurant') return 'Nhà hàng'
  return 'Điểm tham quan'
}
