import type { TravelRecommendation } from '@/types/domain'

export interface AssistantMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: number
  degraded?: boolean
  error?: boolean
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
  lat?: number | null
  lng?: number | null
  rating?: number | null
  reviewCount?: number
  image?: string | null
  price: number | null
  description: string
  reason?: string
  tags?: string[]
  rawRecommendation?: TravelRecommendation
}
