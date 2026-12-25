import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { HotelsService } from '../../hotels/services/hotels.service';
import { toHotelImageResponse } from '../../hotels/mappers/hotel-image.mapper';
import { ListPlacesRequest } from '../../places/dtos/requests/list-places.request';
import { PlaceStatus } from '../../places/entities/place.entity';
import { PlaceNotFoundException } from '../../places/exceptions/place.exceptions';
import type { PlaceDetailsData } from '../../places/interfaces/place.repository.interface';
import { PlacesService } from '../../places/services/places.service';
import { FavoritesService } from '../../users/services/favorites.service';
import { TravelPreferencesService } from '../../users/services/travel-preferences.service';
import type {
  ChatTravelRequest,
  CurrentTripDraftRequest,
  ExploreChatRequest,
  ExploreRecommendationsRequest,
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
  private readonly logger = new Logger(TravelAiService.name);

  constructor(
    @Inject(TRAVEL_AI) private readonly ai: TravelAiIntegration,
    private readonly places: PlacesService,
    private readonly hotels: HotelsService,
    private readonly preferences: TravelPreferencesService,
    @Optional() private readonly favorites?: FavoritesService,
  ) {}

  async recordInteraction(
    userId: string,
    input: { placeId: string; action: 'view' | 'favorite' },
  ) {
    const record = await this.activePlace(input.placeId);
    if (!record) throw new PlaceNotFoundException(input.placeId);
    const placeId =
      record.place.sourceProvider === 'AI_CATALOG'
        ? (record.place.externalProviderId ?? record.place.id)
        : record.place.id;
    const active =
      input.action === 'favorite'
        ? ((await this.favorites?.findMine(userId)) ?? []).some(
            (item) =>
              item.targetId === input.placeId && item.targetType === 'PLACE',
          )
        : undefined;
    try {
      await this.ai.recordInteraction?.(userId, {
        place_id: placeId,
        action: input.action,
        ...(active !== undefined ? { active } : {}),
        event_id: randomUUID(),
        occurred_at: new Date().toISOString(),
      });
      return { recorded: Boolean(this.ai.recordInteraction) };
    } catch (error) {
      if (!(error instanceof TravelAiException)) throw error;
      return { recorded: false }; // Tracking failure must not prevent browsing/favoriting.
    }
  }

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

  async exploreRecommendations(
    actor: { userId: string; isGuest: boolean },
    input: ExploreRecommendationsRequest,
  ): Promise<{
    items: TravelRecommendationResponse[];
    personalized: boolean;
    source: 'ai' | 'rating_fallback';
  }> {
    const manualPreferences = this.normalizePreferences(input.preferences);
    let preferenceNames = manualPreferences;
    const personalized = !actor.isGuest;
    if (personalized && !preferenceNames.length) {
      const saved = await this.preferences.findForUser(actor.userId);
      preferenceNames = saved
        ? [
            ...new Set(
              [...saved.categories, ...saved.topics].map((item) => item.name),
            ),
          ]
        : [];
    }
    const query =
      input.query?.trim() ||
      preferenceNames.join(', ') ||
      'Địa điểm du lịch nổi bật';
    const excluded = await this.loadActivePlacesByIds(
      input.excludePlaceIds ?? [],
    );
    const excludePlaceIds = [...excluded.values()].map((item) =>
      item.place.sourceProvider === 'AI_CATALOG'
        ? (item.place.externalProviderId ?? item.place.id)
        : item.place.id,
    );
    const standardTypes: Record<string, 'Hotel' | 'Restaurant' | 'Attraction'> =
      {
        HOTEL: 'Hotel',
        RESTAURANT: 'Restaurant',
        ATTRACTION: 'Attraction',
      };
    const placeType = input.categoryCode
      ? standardTypes[input.categoryCode]
      : undefined;
    const categories =
      input.categoryCode && !placeType
        ? await this.places.findCatalogOptions()
        : null;
    const category = categories?.categories.find(
      (item) => item.code === input.categoryCode,
    )?.name;
    let candidates: Recommendation[];
    let source: 'ai' | 'rating_fallback' = 'ai';
    try {
      candidates = await this.ai.recommend({
        userId: actor.userId,
        query,
        preferences: preferenceNames,
        personalized,
        city: input.city,
        category,
        placeType,
        inferPlaceType: !input.categoryCode,
        excludePlaceIds,
      });
    } catch (error) {
      if (!(error instanceof TravelAiException)) throw error;
      source = 'rating_fallback';
      const page = await this.places.findPage(
        Object.assign(new ListPlacesRequest(), {
          city: input.city,
          categoryCode: input.categoryCode,
          status: PlaceStatus.ACTIVE,
          sortBy: 'averageRating',
          sortOrder: 'DESC',
          limit: 42,
        }),
      );
      candidates = page.items
        .filter((item) => !(input.excludePlaceIds ?? []).includes(item.place.id))
        .slice(0, 12)
        .map((item) => ({
          placeId: item.place.id,
          type: 'Attraction',
          city: item.place.city ?? '',
          score: item.place.averageRating / 5,
          reasons: ['Xếp theo đánh giá; AI tạm thời không khả dụng'],
        }));
    }
    // All explore hits are catalog places, including lodging POIs which are not bookable hotels.
    const idMap = await this.places.resolveAiPlaceIds(
      candidates.map((item) => item.placeId),
    );
    const mapped = candidates.flatMap((item) =>
      idMap[item.placeId]
        ? [
            {
              ...item,
              placeId: idMap[item.placeId],
              type: item.type,
            },
          ]
        : [],
    );
    const items = await this.hydrateRecommendations(mapped, {
      allowEmpty: true,
    });
    const allowed =
      input.categoryCode && items.length
        ? new Set(
            (
              await this.places.findPage(
                Object.assign(new ListPlacesRequest(), {
                  categoryCode: input.categoryCode,
                  status: PlaceStatus.ACTIVE,
                  limit: 100,
                }),
                items.map((item) => item.id),
              )
            ).items.map((item) => item.place.id),
          )
        : null;
    return {
      items: items.filter(
        (item) =>
          (!allowed || allowed.has(item.id)) &&
          (!input.city ||
            item.city?.toLocaleLowerCase('vi') ===
              input.city.toLocaleLowerCase('vi')) &&
          !(input.excludePlaceIds ?? []).includes(item.id),
      ),
      personalized: personalized && source === 'ai',
      source,
    };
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
    actorOrGuestId: string | { userId: string; isGuest: boolean },
    input: ExploreChatRequest,
  ): Promise<TravelChatResponse> {
    const actor =
      typeof actorOrGuestId === 'string'
        ? { userId: `guest-${actorOrGuestId}`, isGuest: true }
        : actorOrGuestId;
    const mode = input.mode ?? 'recommendation';
    let preferences = this.normalizePreferences(input.preferences);
    if (!actor.isGuest && !preferences.length && mode === 'recommendation') {
      const saved = await this.preferences.findForUser(actor.userId);
      preferences = saved
        ? [
            ...new Set(
              [...saved.categories, ...saved.topics].map((item) => item.name),
            ),
          ]
        : [];
    }
    const result = await this.ai.chat({
      userId: actor.userId,
      message: input.message,
      intent: 'recommendation',
      chatMode: mode,
      conversationId: input.conversationId,
      context: { preferences, ...(input.city ? { city: input.city } : {}) },
      anonymous: actor.isGuest,
    });
    const common = {
      conversationId: result.conversationId,
      discoveryMode: mode,
      status: result.status,
      message: result.message,
      messageSource: result.messageSource,
      degraded: result.degraded,
    };
    const rawItems =
      result.discovery?.items ?? result.recommendations ?? [];
    const idMap =
      typeof this.places.resolveAiPlaceIds === 'function'
        ? await this.places.resolveAiPlaceIds(
            rawItems.map((item) => item.placeId),
          )
        : Object.fromEntries(rawItems.map((item) => [item.placeId, item.placeId]));
    const mapped = rawItems.flatMap((item) =>
      idMap[item.placeId]
        ? [
            {
              ...item,
              placeId: idMap[item.placeId],
              type: item.type,
            },
          ]
        : [],
    );
    const pois = await this.hydrateRecommendations(mapped, {
      allowEmpty: true,
    });
    return {
      ...common,
      intent: 'recommendation',
      result: { type: 'recommendation', pois },
    };
  }

  // backend chuẩn bị yêu cầu cho dịch vụ AI.
  
  async chat(
    userId: string,
    input: ChatTravelRequest,
  ): Promise<TravelChatResponse> {
    let context: Record<string, unknown> = {};
    let effectiveDraftId = input.draftId;
    let effectiveExpectedVersion = input.expectedVersion;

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
      const snapshotHasCatalogStops = Boolean(
        input.currentDraft?.stops?.length,
      );
      const snapshotHasMetadata = Boolean(
        input.currentDraft?.city?.trim() || snapshotHasCatalogStops,
      );
      if (
        input.currentDraft &&
        snapshotHasCatalogStops &&
        (!effectiveDraftId || input.syncSnapshot)
      ) {
        const imported = await this.tryImportDraftSnapshot(
          userId,
          input.currentDraft,
          input.conversationId,
        );
        if (imported) {
          effectiveDraftId = imported.id;
          effectiveExpectedVersion = imported.version;
        }
      }

      if (effectiveDraftId) {
        // When editing an existing AI draft, leave context empty so user's natural
        // chat instructions take precedence over previous form inputs.
        context = {};
      } else if (input.planner) {
        const { days, guests } = this.planBounds(input.planner);
        context = {
          city: input.planner.city,
          start_date: input.planner.startDate,
          days,
          party_size: guests,
          preferences: [
            ...new Set(
              input.planner.interests
                .map((item) => item.trim())
                .filter(Boolean),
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
      } else if (input.currentDraft && snapshotHasMetadata) {
        const draftAsPlan = this.draftToPlanInput(input.currentDraft);
        const { days, guests } = this.planBounds(draftAsPlan, {
          allowPastStartDate: true,
        });
        context = {
          city: draftAsPlan.city,
          start_date: draftAsPlan.startDate,
          days,
          party_size: guests,
          preferences: [
            ...new Set(
              draftAsPlan.interests.map((item) => item.trim()).filter(Boolean),
            ),
          ],
          duration_focus: [],
          transport: 'driving',
          daily_window: { start: '09:00', end: '18:00' },
          query: draftAsPlan.note,
          stops_per_day: 3,
          routing_provider: 'configured',
          allow_estimated_routes: true,
        };
      }
    }

    const result = await this.ai.chat({
      userId,
      requestId: input.requestId,
      actionId: input.actionId,
      actionValues: input.actionValues,
      message: input.message,
      intent: input.intent,
      conversationId: input.conversationId,
      draftId: effectiveDraftId,
      expectedVersion: effectiveExpectedVersion,
      context,
    });
    const common = {
      conversationId: result.conversationId,
      ...(result.suggestedActions
        ? { suggestedActions: result.suggestedActions }
        : {}),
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
    const preview = result.preview
      ? await this.planResponse(
          userId,
          this.effectivePlanInput(result.preview, input),
          result.preview,
          { allowPastStartDate: Boolean(input.draftId || input.currentDraft) },
        )
      : null;
    return {
      ...common,
      intent: result.intent,
      result: { type: 'trip_preview', preview },
    };
  }

  private draftToPlanInput(draft: CurrentTripDraftRequest): PlanTravelRequest {
    return {
      city: draft.city?.trim() ?? '',
      startDate: draft.startDate,
      endDate: draft.endDate,
      adults: draft.adults,
      children: draft.children,
      budget: draft.budget && draft.budget > 0 ? draft.budget : 5_000_000,
      interests: draft.interests ?? [],
      style: 'Cân bằng',
      note: draft.note ?? '',
    };
  }

  private effectivePlanInput(
    preview: PlanPreview,
    input: ChatTravelRequest,
  ): PlanTravelRequest {
    const base =
      input.planner ??
      (input.currentDraft ? this.draftToPlanInput(input.currentDraft) : null);
    const lastDayDate =
      preview.days[preview.days.length - 1]?.date ??
      base?.endDate ??
      preview.startDate;
    const baseGuests = base ? base.adults + base.children : preview.partySize;
    const adults =
      base && baseGuests === preview.partySize
        ? base.adults
        : Math.max(1, preview.partySize - (base?.children ?? 0));
    const children =
      base && baseGuests === preview.partySize
        ? base.children
        : Math.max(0, preview.partySize - adults);
    return {
      city: preview.city ?? base?.city ?? '',
      startDate: preview.startDate,
      endDate: lastDayDate,
      adults,
      children,
      budget: base?.budget ?? 5_000_000,
      interests: base?.interests ?? [],
      style: base?.style ?? 'Cân bằng',
      note: base?.note ?? '',
    };
  }

  private async tryImportDraftSnapshot(
    userId: string,
    draft: CurrentTripDraftRequest,
    conversationId?: string,
  ): Promise<PlanPreview | null> {
    const startMs = Date.parse(draft.startDate);
    const endMs = Date.parse(draft.endDate);
    const days = Math.round((endMs - startMs) / dayMs) + 1;
    if (!Number.isInteger(days) || days < 1 || days > 14) return null;

    const byDay = new Map<
      number,
      Array<{
        placeId: string;
        startTime: string;
        endTime: string;
        notes: string[];
      }>
    >();

    for (const stop of draft.stops) {
      const stopDate = stop.start.slice(0, 10);
      const dayNumber = Math.round((Date.parse(stopDate) - startMs) / dayMs) + 1;
      if (dayNumber < 1 || dayNumber > days) continue;
      const list = byDay.get(dayNumber) ?? [];
      list.push({
        placeId: stop.placeId,
        startTime: this.toVietnamIso(stop.start),
        endTime: this.toVietnamIso(stop.end),
        notes: stop.note?.trim() ? [stop.note.trim()] : [],
      });
      byDay.set(dayNumber, list);
    }

    const dayPlans = Array.from({ length: days }, (_, index) => {
      const dayNum = index + 1;
      const date = new Date(startMs + index * dayMs).toISOString().slice(0, 10);
      const activities = (byDay.get(dayNum) ?? []).sort((a, b) =>
        a.startTime.localeCompare(b.startTime),
      );
      return { day: dayNum, date, activities };
    });

    if (!dayPlans.some((day) => day.activities.length > 0)) return null;

    try {
      return await this.ai.importPreview({
        userId,
        city: draft.city?.trim() ?? '',
        startDate: draft.startDate,
        days,
        partySize: Math.max(1, draft.adults + draft.children),
        preferences: draft.interests?.length ? draft.interests : undefined,
        conversationId,
        dayPlans,
      });
    } catch (error) {
      this.logger.warn(
        `Preview snapshot import failed; falling back to direct chat (${error instanceof Error ? error.message : 'unknown'})`,
      );
      return null;
    }
  }

  private toVietnamIso(value: string): string {
    const trimmed = value.trim();
    if (vietnamTime.test(trimmed)) return trimmed;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
      return `${trimmed}:00+07:00`;
    }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
      return `${trimmed}+07:00`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const shifted = new Date(parsed.getTime() + vietnamOffset);
      return `${shifted.toISOString().slice(0, 19)}+07:00`;
    }
    return trimmed;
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
    options?: { allowPastStartDate?: boolean },
  ): Promise<TravelPlanResponse> {
    const start = Date.parse(input.startDate);
    const { days, guests } = this.planBounds(input, options);
    this.validateSchedule(preview, input.startDate, start, days, guests);
    const activities = preview.days.flatMap((day) => day.activities);
    if (!activities.length) throw new TravelAiException('noPlan');

    const ids = [...new Set(activities.map((item) => item.placeId))];
    const idMap =
      typeof this.places.resolveAiPlaceIds === 'function'
        ? await this.places.resolveAiPlaceIds(ids)
        : Object.fromEntries(ids.map((id) => [id, id]));
    const catalog = await this.loadActivePlacesByIds(Object.values(idMap));
    return toTravelPlan(
      userId,
      input,
      preview,
      activities.map((activity) => {
        const record = catalog.get(idMap[activity.placeId]);
        if (
          !record ||
          record.place.city?.trim().toLowerCase() !==
            input.city.trim().toLowerCase()
        ) {
          throw new TravelAiException('catalog');
        }
        return {
          activity: { ...activity, placeId: record.place.id },
          place: record.place,
        };
      }),
    );
  }

  private planBounds(
    input: PlanTravelRequest,
    options?: { allowPastStartDate?: boolean },
  ) {
    const days =
      (Date.parse(input.endDate) - Date.parse(input.startDate)) / dayMs + 1;
    const guests = input.adults + input.children;
    if (days < 1 || days > 14 || !Number.isInteger(days) || guests > 100) {
      throw new BadRequestException(
        'Chuyến đi cần từ 1 đến 14 ngày và tối đa 100 khách.',
      );
    }
    const today = new Date(Date.now() + vietnamOffset)
      .toISOString()
      .slice(0, 10);
    if (!options?.allowPastStartDate && input.startDate < today)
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
    options?: { allowEmpty?: boolean },
  ): Promise<TravelRecommendationResponse[]> {
    const placeIds = candidates.map((candidate) => candidate.placeId);
    const activePlaces = await this.loadActivePlacesByIds(placeIds);
    const results = await Promise.all(
      candidates.map((candidate) =>
        this.recommendation(candidate, activePlaces),
      ),
    );
    const unique = new Map<string, TravelRecommendationResponse>();
    for (const result of results) {
      if (result && !unique.has(result.id)) unique.set(result.id, result);
    }
    if (candidates.length && !unique.size && !options?.allowEmpty) {
      throw new TravelAiException('catalog');
    }
    return [...unique.values()];
  }

  private async recommendation(
    candidate: Recommendation,
    activePlaces?: Map<string, PlaceDetailsData>,
  ): Promise<TravelRecommendationResponse | null> {
    if (!isUUID(candidate.placeId, '4')) return null;
    const common = {
      score: candidate.score,
      reason: candidate.reasons.join(' · '),
    };
    if (candidate.type === 'Hotel' && !activePlaces?.has(candidate.placeId)) {
      if (typeof this.hotels.findPublicPage !== 'function') return null;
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
    const record =
      activePlaces?.get(candidate.placeId) ??
      (await this.activePlace(candidate.placeId));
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
      (candidate.type === 'Hotel'
        ? 'Khách sạn'
        : candidate.type === 'Restaurant'
          ? 'Nhà hàng'
          : 'Điểm tham quan');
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

  private async loadActivePlacesByIds(
    ids: string[],
  ): Promise<Map<string, PlaceDetailsData>> {
    const validIds = [...new Set(ids.filter((id) => isUUID(id, '4')))];
    if (!validIds.length) return new Map();
    if (typeof this.places.findActiveDetailsByIds === 'function') {
      const items = await this.places.findActiveDetailsByIds(validIds);
      return new Map(
        items
          .filter((item) => item.place.status === PlaceStatus.ACTIVE)
          .map((item) => [item.place.id, item]),
      );
    }
    const entries = await Promise.all(
      validIds.map(async (id) => [id, await this.activePlace(id)] as const),
    );
    return new Map(
      entries.filter(
        (entry): entry is readonly [string, PlaceDetailsData] =>
          entry[1] !== null,
      ),
    );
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
