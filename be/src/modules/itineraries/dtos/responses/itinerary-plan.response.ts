import type { ActivityResponse } from '../../../activities/dtos/responses/activity.response';
import type { StopoverResponse } from '../../../stopovers/dtos/responses/stopover.response';
import type { ItineraryResponse } from './itinerary.response';

export interface ItineraryPlanResponse {
  itinerary: ItineraryResponse;
  stopovers: StopoverResponse[];
  activities: ActivityResponse[];
}
