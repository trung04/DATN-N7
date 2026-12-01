import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { HotelsService } from '../../hotels/services/hotels.service';
import { toHotelImageResponse } from '../../hotels/mappers/hotel-image.mapper';
import { PlaceStatus } from '../../places/entities/place.entity';
import { PlaceNotFoundException } from '../../places/exceptions/place.exceptions';
import { PlacesService } from '../../places/services/places.service';
import { TravelPreferencesService } from '../../users/services/travel-preferences.service';
import type {
  ChatTravelRequest,
  ExploreChatRequest,
  PlanTravelRequest,
  RecommendTravelRequest,
} from '../dtos/requests/travel-ai.request';
import type {
  PlaceReviewsResponse,
  TravelChatResponse,
  TravelPlanResponse,
  TravelRecommendationResponse,
} from '../dtos/responses/travel-ai.response';
import { TravelAiException } from '../exceptions/travel-ai.exceptions';
import { TRAVEL_AI } from '../interfaces/travel-ai.integration';
import type {
  PlanPreview,
  Recommendation,
  TravelAiIntegration,
} from '../interfaces/travel-ai.integration';
import { toTravelPlan } from '../mappers/travel-plan.mapper';

const dayMs = 24 * 60 * 60 * 1000;
const vietnamOffset = 7 * 60 * 60 * 1000;
const vietnamTime =
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?\+07:00$/;

@Injectable()
export class TravelAiService {
  constructor(
    @Inject(TRAVEL_AI) private readonly ai: TravelAiIntegration,
    private readonly places: PlacesService,
    private readonly hotels: HotelsService,
    private readonly preferences: TravelPreferencesService,
  ) {}

  async recommend(
    userId: string,
    input: RecommendTravelRequest,
  ): Promise<TravelRecommendationResponse[]> {
    const saved = input.usePreferences
      ? await this.preferences.findForUser(userId)
      : null;
    const preferenceNames = saved
      ? [...saved.categories, ...saved.topics].map((item) => item.name)
      : [];
    const candidates = await this.ai.recommend({
      userId,
      query: input.query,
      preferences: [...new Set(preferenceNames)],
      personalized: input.usePreferences,
    });

    return this.hydrateRecommendations(candidates);
  }

  async placeReviews(placeId: string): Promise<PlaceReviewsResponse> {
    const record = await this.activePlace(placeId);
    if (!record) return { total: 0, items: [] };
    try {
      return await this.ai.placeReviews(placeId);
    } catch (error) {
      if (error instanceof TravelAiException) {
        return { total: 0, items: [] };
      }
      throw error;
    }
  }

  async exploreChat(
    guestId: string,
    input: ExploreChatRequest,
  ): Promise<TravelChatResponse> {
    const preferences = this.normalizePreferences(input.preferences);
    const result = await this.ai.chat({
      userId: `guest-${guestId}`,
      message: input.message,
      intent: 'recommendation',
      conversationId: input.conversationId,
      context: { preferences },
      anonymous: true,
    });
    const common = {
      conversationId: result.conversationId,
      status: result.status,
      message: result.message,
      messageSource: result.messageSource,
      degraded: result.degraded,
    };
    const pois = await this.hydrateRecommendations(result.recommendations);
    return {
      ...common,
      intent: 'recommendation',
      result: { type: 'recommendation', pois },
    };
  }

  async chat(
    userId: string,
    input: ChatTravelRequest,
  ): Promise<TravelChatResponse> {
    let context: Record<string, unknown> = {};
    if (input.intent === 'recommendation') {
      if (input.preferences !== undefined) {
        context = {
          preferences: this.normalizePreferences(input.preferences),
        };
      } else {
        const saved = input.usePreferences
          ? await this.preferences.findForUser(userId)
          : null;
        context = {
          preferences: saved
            ? [...saved.categories, ...saved.topics].map((item) => item.name)
            : [],
        };
      }
    } else {
      if (!input.planner) {
        throw new BadRequestException(
          'Cần thông tin chuyến đi cho yêu cầu lập lịch trình.',
        );
      }
      const { days, guests } = this.planBounds(input.planner);
      context = {
        city: input.planner.city,
        start_date: input.planner.startDate,
        days,
        party_size: guests,
        preferences: [
          ...new Set(
            input.planner.interests.map((item) => item.trim()).filter(Boolean),
          ),
        ],
        duration_focus: [],
        transport: 'driving',
        daily_window: { start: '09:00', end: '18:00' },
        query: [input.planner.style, input.planner.note]
          .filter(Boolean)
          .join('. '),
        stops_per_day: input.planner.style === 'Nghỉ dưỡng' ? 2 : 3,
        routing_provider: 'configured',
        allow_estimated_routes: true,
      };
    }

    const result = await this.ai.chat({
      userId,
      message: input.message,
      intent: input.intent,
      conversationId: input.conversationId,
      context,
    });
    const common = {
      conversationId: result.conversationId,
      status: result.status,
      message: result.message,
      messageSource: result.messageSource,
      degraded: result.degraded,
    };
    if (result.intent === 'recommendation') {
      const pois = await this.hydrateRecommendations(result.recommendations);
      return {
        ...common,
        intent: result.intent,
        result: { type: 'recommendation', pois },
      };
    }
    const preview =
      result.preview && input.planner
        ? await this.planResponse(userId, input.planner, result.preview)
        : null;
    return {
      ...common,
      intent: result.intent,
      result: { type: 'trip_preview', preview },
    };
  }

  async plan(
    userId: string,
    input: PlanTravelRequest,
  ): Promise<TravelPlanResponse> {
    const { days, guests } = this.planBounds(input);

    const preview = await this.ai.preview({
      userId,
      city: input.city,
      startDate: input.startDate,
      days,
      guests,
      preferences: [
        ...new Set(input.interests.map((item) => item.trim()).filter(Boolean)),
      ],
      query: [input.style, input.note].filter(Boolean).join('. '),
      stopsPerDay: input.style === 'Nghỉ dưỡng' ? 2 : 3,
    });

    return this.planResponse(userId, input, preview);
  }

  private async planResponse(
    userId: string,
    input: PlanTravelRequest,
    preview: PlanPreview,
  ): Promise<TravelPlanResponse> {
    const start = Date.parse(input.startDate);
    const { days, guests } = this.planBounds(input);
    this.validateSchedule(preview, input.startDate, start, days, guests);
    const activities = preview.days.flatMap((day) => day.activities);
    if (!activities.length) throw new TravelAiException('noPlan');

    const ids = [...new Set(activities.map((item) => item.placeId))];
    const catalog = new Map(
      await Promise.all(
        ids.map(async (id) => [id, await this.activePlace(id)] as const),
      ),
    );
    return toTravelPlan(
      userId,
      input,
      preview,
      activities.map((activity) => {
        const record = catalog.get(activity.placeId);
        if (
          !record ||
          record.place.city?.trim().toLowerCase() !==
            input.city.trim().toLowerCase()
        ) {
          throw new TravelAiException('catalog');
        }
        return { activity, place: record.place };
      }),
    );
  }

  private planBounds(input: PlanTravelRequest) {
    const days =
      (Date.parse(input.endDate) - Date.parse(input.startDate)) / dayMs + 1;
    const guests = input.adults + input.children;
    if (days < 1 || days > 10 || !Number.isInteger(days) || guests > 100) {
      throw new BadRequestException(
        'Chuyến đi cần từ 1 đến 10 ngày và tối đa 100 khách.',
      );
    }
    const today = new Date(Date.now() + vietnamOffset)
      .toISOString()
      .slice(0, 10);
    if (input.startDate < today)
      throw new BadRequestException('Ngày bắt đầu không được ở quá khứ.');
    return { days, guests };
  }

  private validateSchedule(
    preview: PlanPreview,
    startDate: string,
    start: number,
    days: number,
    guests: number,
  ): void {
    if (
      preview.startDate !== startDate ||
      preview.days.length !== days ||
      preview.partySize !== guests
    ) {
      throw new TravelAiException('invalid');
    }

    for (const [index, day] of preview.days.entries()) {
      if (
        day.date !== new Date(start + index * dayMs).toISOString().slice(0, 10)
      ) {
        throw new TravelAiException('invalid');
      }
      let previousEnd = -Infinity;
      for (const activity of day.activities) {
        const activityStart = Date.parse(activity.start);
        const activityEnd = Date.parse(activity.end);
        if (
          !vietnamTime.test(activity.start) ||
          !vietnamTime.test(activity.end) ||
          !activity.start.startsWith(`${day.date}T`) ||
          !activity.end.startsWith(`${day.date}T`) ||
          !Number.isFinite(activityStart) ||
          !Number.isFinite(activityEnd) ||
          activityStart < previousEnd ||
          activityEnd <= activityStart
        )
          throw new TravelAiException('invalid');
        previousEnd = activityEnd;
      }
    }
  }

  private async hydrateRecommendations(
    candidates: Recommendation[],
  ): Promise<TravelRecommendationResponse[]> {
    const results = await Promise.all(
      candidates.map((candidate) => this.recommendation(candidate)),
    );
    const unique = new Map<string, TravelRecommendationResponse>();
    for (const result of results) {
      if (result && !unique.has(result.id)) unique.set(result.id, result);
    }
    if (candidates.length && !unique.size) {
      throw new TravelAiException('catalog');
    }
    return [...unique.values()];
  }

  private async recommendation(
    candidate: Recommendation,
  ): Promise<TravelRecommendationResponse | null> {
    if (!isUUID(candidate.placeId, '4')) return null;
    const common = {
      score: candidate.score,
      reason: candidate.reasons.join(' · '),
    };
    if (candidate.type === 'Hotel') {
      const { items } = await this.hotels.findPublicPage({
        placeId: candidate.placeId,
        page: 1,
        limit: 1,
        sortBy: 'name',
        sortOrder: 'ASC',
      });
      const hotel = items[0];
      if (!hotel) return null;
      const firstImage = hotel.images?.find((entry) => entry.image);
      return {
        ...common,
        id: hotel.id,
        type: 'hotel',
        name: hotel.name,
        city: candidate.city,
        address: hotel.address ?? null,
        category: hotel.starRating
          ? `Khách sạn ${hotel.starRating} sao`
          : 'Khách sạn',
        lat: hotel.latitude ?? null,
        lng: hotel.longitude ?? null,
        rating: hotel.starRating ?? null,
        reviewCount: 0,
        image: firstImage ? toHotelImageResponse(firstImage).url : null,
        openingHours: null,
        bestVisitTimes: [],
        estimatedVisitDurationMinutes: null,
        price: null,
        tags: [],
        description: hotel.description ?? '',
      };
    }
    const record = await this.activePlace(candidate.placeId);
    if (!record) return null;
    const categoryLabelMap: Record<string, string> = {
      ATTRACTION: 'Điểm tham quan',
      RESTAURANT: 'Nhà hàng',
      HOTEL: 'Khách sạn',
    };
    const rawCategory = record.categories?.[0]?.name ?? record.category;
    const resolvedCategory =
      (rawCategory && categoryLabelMap[rawCategory.toUpperCase()]) ||
      rawCategory ||
      (candidate.type === 'Restaurant' ? 'Nhà hàng' : 'Điểm tham quan');
    return {
      ...common,
      id: record.place.id,
      type: candidate.type === 'Restaurant' ? 'restaurant' : 'destination',
      name: record.place.name,
      city: record.place.city ?? candidate.city,
      address: record.place.address ?? null,
      category: resolvedCategory,
      lat: record.place.latitude ?? null,
      lng: record.place.longitude ?? null,
      rating: record.place.averageRating ?? null,
      reviewCount: record.place.reviewCount ?? 0,
      image: record.primaryImageUrl ?? record.images?.[0]?.imageUrl ?? null,
      openingHours: record.place.openingHours?.display ?? null,
      bestVisitTimes: record.place.bestVisitTimes ?? [],
      estimatedVisitDurationMinutes:
        record.place.estimatedVisitDurationMinutes ?? null,
      price: record.price?.currency === 'VND' ? record.price.minPrice : null,
      tags: record.tags,
      description: record.place.description ?? '',
    };
  }

  private normalizePreferences(items?: string[]): string[] {
    if (!items?.length) return [];
    return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
  }

  private async activePlace(id: string) {
    if (!isUUID(id, '4')) return null;
    try {
      const result = await this.places.findDetailsById(id);
      return result.place.status === PlaceStatus.ACTIVE ? result : null;
    } catch (error) {
      if (error instanceof PlaceNotFoundException) return null;
      throw error;
    }
  }
}
