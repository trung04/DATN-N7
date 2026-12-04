import type { PlanTravelRequest } from '../requests/travel-ai.request';

export interface TravelRecommendationResponse {
  id: string;
  type: 'destination' | 'hotel' | 'restaurant';
  name: string;
  city: string;
  address: string | null;
  category: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  reviewCount: number;
  image: string | null;
  openingHours: string | null;
  bestVisitTimes: string[];
  estimatedVisitDurationMinutes: number | null;
  price: number | null;
  tags: string[];
  description: string;
  score: number;
  reason: string;
}

export interface PlaceReviewResponse {
  id: string;
  rating: number;
  text: string;
  occurredAt: string | null;
}

export interface PlaceReviewsResponse {
  total: number;
  items: PlaceReviewResponse[];
}

interface TravelChatResponseBase {
  discovery?: {mode: 'search' | 'recommendation'; pois: TravelRecommendationResponse[]};
  suggestedActions?: import('../../interfaces/travel-ai.integration').SuggestedChatAction[];
  conversationId: string;
  status: string;
  message: string;
  messageSource: 'gemini' | 'template_fallback' | 'template' | 'workflow';
  degraded: boolean;
}

export type TravelChatResponse =
  | (TravelChatResponseBase & {
      intent: 'recommendation';
      result: {
        type: 'recommendation';
        pois: TravelRecommendationResponse[];
      };
    })
  | (TravelChatResponseBase & {
      intent: 'trip_planning';
      result: {
        type: 'trip_preview';
        preview: TravelPlanResponse | null;
      };
    });

export interface TravelPlanResponse {
  trip: {
    id: string;
    userId: string;
    name: string;
    city: string;
    startDate: string;
    endDate: string;
    adults: number;
    children: number;
    budget: number;
    note: string;
    status: 'DRAFT';
    source: 'demo-planner';
  };
  stops: Array<{
    id: string;
    tripId: string;
    placeId: string;
    name: string;
    address: string;
    lat?: number;
    lng?: number;
    start: string;
    end: string;
    order: number;
    note: string;
    distanceKmFromPrevious?: number | null;
    travelMinutesFromPrevious?: number | null;
  }>;
  activities: Array<{
    id: string;
    stopId: string;
    placeId: string;
    name: string;
    start: string;
    end: string;
    order: number;
    note: string;
    cost: null;
  }>;
  totalCost: null;
  draftId?: string;
  draftVersion?: number;
  changedDay?: number | null;
  totalDistanceKm?: number | null;
  routingDays?: Array<{
    date: string;
    totalDistanceKm: number | null;
    totalTravelMinutes: number | null;
    returnLeg?: {distanceKm: number | null; travelMinutes: number | null} | null;
  }>;
  explanation: string;
  warnings: string[];
  input: PlanTravelRequest;
}
