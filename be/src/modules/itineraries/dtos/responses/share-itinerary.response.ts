import type { ItineraryRoutingSummary } from '../../types/itinerary-routing-summary';

export class ShareItineraryResponse {
  shareToken: string;
  shareUrl: string;
  isShared: boolean;
  sharedAt: string;
}

export class SharedItineraryActivityResponse {
  id: string;
  stopoverId: string;
  activityOrder: number;
  name: string;
  description: string | null;
  startTime: string;
  endTime: string;
  estimatedCost: number | null;
  currency: string;
}

export class SharedItineraryStopoverResponse {
  id: string;
  placeId: string | null;
  customName: string | null;
  customAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  stopOrder: number;
  arrivalTime: string;
  departureTime: string;
  description: string | null;
}

/**
 * Read-only public payload for shared itinerary links.
 * Intentionally omits owner identifiers (touristUserId, email, booking info).
 */
export class SharedItineraryResponse {
  name: string;
  destinationCity: string;
  description: string | null;
  startDate: string;
  endDate: string;
  timezone: string;
  adultCount: number;
  childCount: number;
  budget: number | null;
  currency: string;
  isAiGenerated: boolean;
  routingSummary: ItineraryRoutingSummary | null;
  sharedAt: string;
  stopovers: SharedItineraryStopoverResponse[];
  activities: SharedItineraryActivityResponse[];
}
