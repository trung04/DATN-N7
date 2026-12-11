import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PlatformSettingsService } from '../../../platform-settings/platform-settings.service';
import { TravelAiException } from '../../exceptions/travel-ai.exceptions';
import type {
  CatalogSyncInput,
  CatalogSyncResult,
  ChatInput,
  ChatResult,
  PlaceReviewsPage,
  PlaceSearchInput,
  PlaceSearchPage,
  PlanInput,
  PlanPreview,
  PreviewImportInput,
  RecommendInput,
  Recommendation,
  TravelAiIntegration,
} from '../../interfaces/travel-ai.integration';
import {
  readChat,
  readPlaceReviews,
  readPlaceSearch,
  readPreview,
  readRecommendations,
} from './contracts/travel-ai.contract';

const maxResponseBytes = 2 * 1024 * 1024;
const maxConcurrentRequests = 6;
const maxConcurrentSearches = 3;
const searchTimeoutMs = 45000;

@Injectable()
export class FastApiTravelAiClient implements TravelAiIntegration {
  private readonly logger = new Logger(FastApiTravelAiClient.name);
  private readonly activeUsers = new Set<string>();
  private activeSearches = 0;

  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly settings?: PlatformSettingsService,
  ) {}

  private routingProvider(): 'osrm' | 'mapbox' | 'configured' {
    const raw = (
      this.settings?.get<string>('AI_ROUTING_PROVIDER') ??
      this.config.get<string>('AI_ROUTING_PROVIDER') ??
      'configured'
    ).trim();
    if (raw === 'osrm' || raw === 'mapbox') return raw;
    return 'configured';
  }

  async recordInteraction(
    userId: string,
    event: {
      place_id: string;
      action: 'view' | 'favorite';
      active?: boolean;
      event_id: string;
      occurred_at: string;
    },
  ): Promise<void> {
    await this.post(
      `/api/v1/users/${encodeURIComponent(userId)}/interactions`,
      userId,
      event,
    );
  }

  async syncCatalogPlace(input: CatalogSyncInput): Promise<CatalogSyncResult> {
    const result = (await this.post(
      '/api/v1/indexing/catalog-sync',
      null,
      {
        backend_place_id: input.backendPlaceId,
        ...(input.externalPlaceId
          ? { external_place_id: input.externalPlaceId }
          : {}),
        revision: input.revision,
        operation: input.operation,
        ...(input.place ? { place: input.place } : {}),
      },
      true,
    )) as Record<string, unknown>;
    return {
      status: String(result?.status ?? 'UNKNOWN'),
      placeId: String(result?.place_id ?? input.backendPlaceId),
      revision: Number(result?.revision ?? input.revision),
      eventId:
        typeof result?.event_id === 'string' ? result.event_id : undefined,
    };
  }

  async recommend(input: RecommendInput): Promise<Recommendation[]> {
    // Read-only background suggestions share the bounded search pool, not the
    // user's planner lock. Identity remains server-bound in the request body.
    const result = await this.post(
      '/api/v1/recommendations',
      null,
      {
        user_id: input.userId,
        mode: input.personalized ? 'auto' : 'content_rating',
        query: input.query,
        preferences: input.preferences,
        city: input.city,
        category: input.category,
        place_type: input.placeType,
        ...(input.inferPlaceType ? { infer_place_type: true } : {}),
        exclude_place_ids: input.excludePlaceIds ?? [],
        preference_alpha: input.preferences.length ? 0.85 : 0.5,
        limit: input.limit ?? 12,
      },
      true,
    );
    return readRecommendations(result, input.userId);
  }

  async preview(input: PlanInput): Promise<PlanPreview> {
    const result = await this.post('/api/v1/trips/preview', input.userId, {
      user_id: input.userId,
      city: input.city,
      start_date: input.startDate,
      days: input.days,
      party_size: input.guests,
      preferences: input.preferences,
      query: input.query || null,
      stops_per_day: input.stopsPerDay,
      routing_provider: this.routingProvider(),
      allow_estimated_routes: true,
    });
    return readPreview(result, input.userId);
  }

  async importPreview(input: PreviewImportInput): Promise<PlanPreview> {
    const result = await this.post(
      '/api/v1/trips/previews/import',
      input.userId,
      {
        user_id: input.userId,
        city: input.city,
        start_date: input.startDate,
        days: input.days,
        party_size: input.partySize,
        preferences: input.preferences ?? [],
        conversation_id: input.conversationId ?? null,
        routing_provider: this.routingProvider(),
        day_plans: input.dayPlans.map((day) => ({
          day: day.day,
          date: day.date,
          activities: day.activities.map((activity) => ({
            place_id: activity.placeId,
            start_time: activity.startTime,
            end_time: activity.endTime,
            notes: activity.notes,
          })),
        })),
      },
    );
    return readPreview(result, input.userId);
  }

  async chat(input: ChatInput): Promise<ChatResult> {
    const result = await this.post(
      '/api/v1/chat',
      input.anonymous ? null : input.userId,
      {
        user_id: input.userId,
        message: input.message,
        ...(input.chatMode ? { chat_mode: input.chatMode } : {}),
        ...(input.actionId
          ? {
              action_id: input.actionId,
              action_values: input.actionValues ?? {},
            }
          : {}),
        ...(input.intent === 'recommendation'
          ? { intent: 'recommendation' }
          : {}),
        conversation_id: input.conversationId ?? null,
        ...(input.requestId ? { request_id: input.requestId } : {}),
        ...(input.draftId ? { draft_id: input.draftId } : {}),
        ...(input.expectedVersion !== undefined
          ? { expected_version: input.expectedVersion }
          : {}),
        context: input.context,
        use_llm: true,
        preview_only: input.intent === 'trip_planning',
        routing_provider: this.routingProvider(),
      },
    );
    return readChat(result, input.intent, input.userId, input.chatMode);
  }

  async searchPlaces(input: PlaceSearchInput): Promise<PlaceSearchPage> {
    const result = await this.post(
      '/api/v1/search/places',
      null,
      {
        query: input.query,
        method: 'hybrid',
        filters: {
          city: input.city,
          ...(input.placeType ? { place_type: input.placeType } : {}),
          ...(input.category ? { category: input.category } : {}),
        },
        sort_by: input.sortBy,
        sort_order: input.sortOrder.toLowerCase(),
        offset: input.offset,
        limit: input.limit,
      },
      true,
    );
    return readPlaceSearch(result, input);
  }

  async placeReviews(placeId: string): Promise<PlaceReviewsPage> {
    const result = await this.get(
      `/api/v1/places/${encodeURIComponent(placeId)}/reviews`,
    );
    return readPlaceReviews(result);
  }

  private async get(path: string): Promise<unknown> {
    const key = this.config.getOrThrow<string>('AI_API_KEY').trim();
    if (!key) throw new TravelAiException('configuration');

    const baseUrl = this.config.getOrThrow<string>('AI_BASE_URL');
    const timeoutMs = this.config.getOrThrow<number>('AI_TIMEOUT_MS');
    const signal = AbortSignal.timeout(Math.min(timeoutMs, searchTimeoutMs));
    const startedAt = Date.now();
    const requestId = randomUUID();
    let status: number | undefined;

    if (
      this.activeUsers.size + this.activeSearches >= maxConcurrentRequests ||
      this.activeSearches >= maxConcurrentSearches
    ) {
      throw new TravelAiException('throttled');
    }
    this.activeSearches++;
    try {
      const response = await fetch(new URL(path, baseUrl), {
        method: 'GET',
        redirect: 'error',
        signal,
        headers: {
          'X-API-Key': key,
          'X-Request-ID': requestId,
        },
      });
      status = response.status;
      if (status === 404) {
        await response.body?.cancel();
        return { total: 0, items: [] };
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (status === 429) throw new TravelAiException('throttled');
        if (status === 504) throw new TravelAiException('timeout');
        if (status === 503) throw new TravelAiException('unavailable');
        throw new TravelAiException('upstream');
      }
      return await this.readJson(response);
    } catch (error) {
      const failure =
        error instanceof TravelAiException
          ? error
          : new TravelAiException(signal.aborted ? 'timeout' : 'unavailable');
      this.logger.warn({
        path,
        status,
        durationMs: Date.now() - startedAt,
        requestId,
        code: failure.code,
      });
      throw failure;
    } finally {
      this.activeSearches--;
    }
  }

  private async post(
    path: string,
    userId: string | null,
    body: object,
    useSearchTimeout = false,
  ): Promise<unknown> {
    const key = this.config.getOrThrow<string>('AI_API_KEY').trim();
    if (!key) throw new TravelAiException('configuration');

    const baseUrl = this.config.getOrThrow<string>('AI_BASE_URL');
    const timeoutMs = this.config.getOrThrow<number>('AI_TIMEOUT_MS');
    const signal = AbortSignal.timeout(
      useSearchTimeout ? Math.min(timeoutMs, searchTimeoutMs) : timeoutMs,
    );
    const startedAt = Date.now();
    const requestId = randomUUID();
    let status: number | undefined;

    if (
      this.activeUsers.size + this.activeSearches >= maxConcurrentRequests ||
      (userId
        ? this.activeUsers.has(userId)
        : this.activeSearches >= maxConcurrentSearches)
    ) {
      throw new TravelAiException('throttled');
    }
    if (userId) this.activeUsers.add(userId);
    else this.activeSearches++;
    try {
      const response = await fetch(new URL(path, baseUrl), {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': key,
          'X-Request-ID': requestId,
        },
        body: JSON.stringify(body),
      });
      status = response.status;
      if (!response.ok) {
        await response.body?.cancel();
        if (status === 429) throw new TravelAiException('throttled');
        if (status === 504) throw new TravelAiException('timeout');
        if (status === 503) throw new TravelAiException('unavailable');
        if (status === 422 && path.endsWith('/trips/preview')) {
          throw new TravelAiException('noPlan');
        }
        throw new TravelAiException('upstream');
      }
      return await this.readJson(response);
    } catch (error) {
      const failure =
        error instanceof TravelAiException
          ? error
          : new TravelAiException(signal.aborted ? 'timeout' : 'unavailable');
      this.logger.warn({
        path,
        status,
        durationMs: Date.now() - startedAt,
        requestId,
        code: failure.code,
      });
      throw failure;
    } finally {
      if (userId) this.activeUsers.delete(userId);
      else this.activeSearches--;
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    if (
      !response.body ||
      !response.headers.get('content-type')?.includes('application/json')
    ) {
      await response.body?.cancel();
      throw new TravelAiException('invalid');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxResponseBytes) {
          await reader.cancel();
          throw new TravelAiException('invalid');
        }
        text += decoder.decode(value, { stream: true });
      }
    } finally {
      reader.releaseLock();
    }

    try {
      return JSON.parse(text + decoder.decode()) as unknown;
    } catch {
      throw new TravelAiException('invalid');
    }
  }
}
