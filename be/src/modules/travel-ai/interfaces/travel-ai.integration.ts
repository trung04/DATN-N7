export const TRAVEL_AI = Symbol('TRAVEL_AI');

export interface RecommendInput {
  userId: string;
  query: string;
  preferences: string[];
  personalized: boolean;
}

export interface Recommendation {
  placeId: string;
  type: 'Hotel' | 'Restaurant' | 'Attraction';
  city: string;
  score: number;
  reasons: string[];
}

export interface PlanInput {
  userId: string;
  city: string;
  startDate: string;
  days: number;
  guests: number;
  preferences: string[];
  query: string;
  stopsPerDay: number;
}

export interface PlanPreview {
  id: string;
  startDate: string;
  partySize: number;
  summary: string;
  warnings: string[];
  days: Array<{
    date: string;
    activities: Array<{
      placeId: string;
      start: string;
      end: string;
      notes: string[];
    }>;
  }>;
}

export interface PlaceSearchInput {
  query: string;
  city?: string;
  category?: string;
  sortBy: 'relevance' | 'name' | 'rating';
  sortOrder: 'ASC' | 'DESC';
  offset: number;
  limit: number;
}

export interface PlaceSearchPage {
  ids: string[];
  total: number;
  usedSemanticRanking: boolean;
}

export type TravelChatIntent = 'recommendation' | 'trip_planning';

export interface ChatInput {
  userId: string;
  message: string;
  intent: TravelChatIntent;
  conversationId?: string;
  context: Record<string, unknown>;
  anonymous?: boolean;
}

interface ChatResultBase {
  conversationId: string;
  intent: TravelChatIntent;
  status: string;
  message: string;
  messageSource: 'gemini' | 'template_fallback' | 'template' | 'workflow';
  degraded: boolean;
}

export type ChatResult =
  | (ChatResultBase & {
      intent: 'recommendation';
      recommendations: Recommendation[];
      preview: null;
    })
  | (ChatResultBase & {
      intent: 'trip_planning';
      recommendations: [];
      preview: PlanPreview | null;
    });

export interface PlaceReviewItem {
  id: string;
  rating: number;
  text: string;
  occurredAt: string | null;
}

export interface PlaceReviewsPage {
  total: number;
  items: PlaceReviewItem[];
}

export interface TravelAiIntegration {
  recommend(input: RecommendInput): Promise<Recommendation[]>;
  preview(input: PlanInput): Promise<PlanPreview>;
  chat(input: ChatInput): Promise<ChatResult>;
  searchPlaces(input: PlaceSearchInput): Promise<PlaceSearchPage>;
  placeReviews(placeId: string): Promise<PlaceReviewsPage>;
}
