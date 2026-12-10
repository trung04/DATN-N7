export const TRAVEL_AI = Symbol('TRAVEL_AI');

export interface RecommendInput {
  userId: string;
  query: string;
  preferences: string[];
  personalized: boolean;
  city?: string;
  category?: string;
  placeType?: 'Hotel' | 'Restaurant' | 'Attraction';
  inferPlaceType?: boolean;
  excludePlaceIds?: string[];
  limit?: number;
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
  city?: string;
  version?: number;
  changedDay?: number | null;
  totalDistanceKm?: number | null;
  startDate: string;
  partySize: number;
  summary: string;
  warnings: string[];
  days: Array<{
    date: string;
    totalDistanceKm?: number | null;
    totalTravelMinutes?: number | null;
    returnLeg?: { distanceKm: number | null; travelMinutes: number | null } | null;
    activities: Array<{
      placeId: string;
      start: string;
      end: string;
      notes: string[];
      distanceKmFromPrevious?: number | null;
      travelMinutesFromPrevious?: number | null;
    }>;
  }>;
}

export interface PreviewImportInput {
  userId: string;
  city: string;
  startDate: string;
  days: number;
  partySize: number;
  preferences?: string[];
  conversationId?: string;
  dayPlans: Array<{
    day: number;
    date: string;
    activities: Array<{
      placeId: string;
      startTime: string;
      endTime: string;
      notes: string[];
    }>;
  }>;
}

export interface PlaceSearchInput {
  query: string;
  city?: string;
  placeType?: 'Hotel' | 'Restaurant' | 'Attraction';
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
  reasonsById?: Record<string, string[]>;
  inferredFilters?: Record<string, unknown> | null;
  warnings?: string[];
  unsupportedRequirements?: string[];
}

export type TravelChatIntent = 'recommendation' | 'trip_planning';

export interface ChatInput {
  chatMode?: 'planner' | 'search' | 'recommendation';
  actionId?: string;
  actionValues?: {
    selectedIds?: string[];
    start?: string;
    end?: string;
    date?: string;
  };
  requestId?: string;
  userId: string;
  message: string;
  intent: TravelChatIntent;
  conversationId?: string;
  draftId?: string;
  expectedVersion?: number;
  context: Record<string, unknown>;
  anonymous?: boolean;
}

export interface SuggestedChatAction {
  id: string;
  label: string;
  kind: 'button' | 'select' | 'compare' | 'window' | 'date';
  options: { id: string; label: string }[];
  minSelections: number;
  maxSelections: number;
  start?: string;
  end?: string;
}

interface ChatResultBase {
  discovery?: { mode: 'search' | 'recommendation'; items: Recommendation[] };
  suggestedActions?: SuggestedChatAction[];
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

export interface AiCatalogPlacePayload {
  place_id: string;
  name: string;
  place_type: 'Hotel' | 'Restaurant' | 'Attraction';
  city: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  description?: string | null;
  categories?: string[];
  amenities?: string[];
  tags?: string[];
  best_visit_times?: string[];
  suitable_for?: string[];
  rating?: number | null;
  review_count?: number;
  duration_minutes?: number | null;
  opening_hours?: string | null;
  price?: {
    is_free: boolean;
    min_price: number;
    max_price: number;
    currency: string;
  } | null;
  contact?: {
    phone?: string | null;
    website?: string | null;
  } | null;
  image_url?: string | null;
  image_urls?: string[];
  image_count?: number;
  source?: string | null;
  active: boolean;
}

export interface CatalogSyncInput {
  backendPlaceId: string;
  externalPlaceId?: string | null;
  revision: number;
  operation: 'TEXT_UPSERT' | 'TEXT_DELETE';
  place?: AiCatalogPlacePayload | null;
}

export interface CatalogSyncResult {
  status: string;
  placeId: string;
  revision: number;
  eventId?: string | null;
}

export interface TravelAiIntegration {
  recordInteraction?(
    userId: string,
    event: {
      place_id: string;
      action: 'view' | 'favorite';
      active?: boolean;
      event_id: string;
      occurred_at: string;
    },
  ): Promise<void>;
  syncCatalogPlace?(input: CatalogSyncInput): Promise<CatalogSyncResult>;
  recommend(input: RecommendInput): Promise<Recommendation[]>;
  preview(input: PlanInput): Promise<PlanPreview>;
  importPreview(input: PreviewImportInput): Promise<PlanPreview>;
  chat(input: ChatInput): Promise<ChatResult>;
  searchPlaces(input: PlaceSearchInput): Promise<PlaceSearchPage>;
  placeReviews(placeId: string): Promise<PlaceReviewsPage>;
}
