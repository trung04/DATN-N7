import { TravelAiException } from '../../../exceptions/travel-ai.exceptions';
import type {
  ChatResult,
  SuggestedChatAction,
  PlaceReviewItem,
  PlaceReviewsPage,
  PlaceSearchInput,
  PlaceSearchPage,
  PlanPreview,
  Recommendation,
  TravelChatIntent,
} from '../../../interfaces/travel-ai.integration';

export function readPlaceReviews(value: unknown): PlaceReviewsPage {
  const result = record(value);
  const rows = Array.isArray(result.items) ? result.items.slice(0, 50) : [];
  const items: PlaceReviewItem[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const rawText =
      typeof row.text === 'string' && row.text.trim()
        ? row.text.trim()
        : typeof row.normalized_text === 'string' && row.normalized_text.trim()
          ? row.normalized_text.trim()
          : '';
    if (!rawText) continue;
    const id =
      typeof row.review_id === 'string' && row.review_id.trim()
        ? row.review_id.trim().slice(0, 128)
        : `review-${items.length + 1}`;
    const rating =
      typeof row.rating === 'number' && Number.isFinite(row.rating)
        ? Math.min(5, Math.max(1, row.rating))
        : 5;
    const occurredAt =
      typeof row.occurred_at === 'string' && row.occurred_at.trim()
        ? row.occurred_at.trim().slice(0, 64)
        : null;
    items.push({
      id,
      rating,
      text: rawText.slice(0, 2000),
      occurredAt,
    });
  }
  const total =
    typeof result.total === 'number' && Number.isSafeInteger(result.total) && result.total >= items.length
      ? result.total
      : items.length;
  return { total, items };
}

export function readPlaceSearch(
  value: unknown,
  input: PlaceSearchInput,
): PlaceSearchPage {
  const result = record(value);
  const total = number(result.total);
  if (
    !Number.isSafeInteger(total) ||
    total < 0 ||
    result.limit !== input.limit ||
    result.offset !== input.offset ||
    (result.retrieval !== 'local_exact_bge_bm25_rrf' &&
      result.retrieval !== 'qdrant_bge_bm25_rrf')
  )
    invalid();

  const rows = list(result.results, input.limit).map(record);
  const ids = rows.map((row) => text(row.place_id, 128));
  if (
    ids.length !== Math.min(input.limit, Math.max(0, total - input.offset)) ||
    new Set(ids).size !== ids.length
  )
    invalid();
  const reasonsById: Record<string, string[]> = {};
  for (const row of rows) {
    const id = String(row.place_id);
    if (Array.isArray(row.reasons) && row.reasons.length > 0) {
      reasonsById[id] = texts(row.reasons, 20, 500);
    }
  }
  const inferredFilters =
    result.inferred_filters &&
    typeof result.inferred_filters === 'object' &&
    !Array.isArray(result.inferred_filters)
      ? (result.inferred_filters as Record<string, unknown>)
      : null;
  return {
    ids,
    total,
    usedSemanticRanking: rows.some(
      (row) => typeof row.semantic_score === 'number',
    ),
    reasonsById,
    inferredFilters,
    warnings:
      result.warnings === undefined ? [] : texts(result.warnings, 100, 2000),
    unsupportedRequirements:
      result.unsupported_requirements === undefined
        ? []
        : texts(result.unsupported_requirements, 100, 2000),
  };
}

function invalid(): never {
  throw new TravelAiException('invalid');
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) invalid();
  return value as unknown[];
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    invalid();
  return value;
}

function texts(value: unknown, count: number, length: number): string[] {
  return list(value, count).map((item) => text(item, length));
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid();
  return value;
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') invalid();
  return value;
}

function chatMessageSource(
  value: unknown,
): ChatResult['messageSource'] {
  const source = value ?? 'workflow';
  if (
    source !== 'gemini' &&
    source !== 'template_fallback' &&
    source !== 'template' &&
    source !== 'workflow'
  )
    invalid();
  return source;
}

function placeType(value: unknown): Recommendation['type'] {
  if (value === 'Hotel' || value === 'Restaurant' || value === 'Attraction')
    return value;
  return invalid();
}

export function readRecommendations(
  value: unknown,
  userId: string,
): Recommendation[] {
  const result = record(value);
  if (result.user_id !== userId) invalid();

  return list(result.recommendations, 12).map((item) => {
    const row = record(item);
    return {
      placeId: text(row.place_id, 128),
      type: placeType(row.place_type),
      city: text(row.city, 120),
      score: number(row.score),
      reasons: texts(row.reasons, 50, 500),
    };
  });
}

function readRecommendationItems(value: unknown): Recommendation[] {
  return list(value, 200).map((item) => {
    const row = record(item);
    return {
      placeId: text(row.place_id, 128),
      type: placeType(row.place_type),
      city: text(row.city, 120),
      score: number(row.score),
      reasons: texts(row.reasons, 50, 500),
    };
  });
}

const plannerEnvelopeIntents = new Set([
  'trip_planning',
  'replanning',
  'general_chat',
  'out_of_scope',
  'provide_requirements',
  'new_trip',
  'save_trip',
  'view_trip',
  'cancel_action',
  'restore_trip',
]);

function readSuggestedActions(value: unknown): SuggestedChatAction[] {
  return list(value, 4).map((raw) => {
    const item = record(raw);
    const kind = text(item.kind, 20);
    if (!['button', 'select', 'compare', 'window', 'date'].includes(kind)) {
      invalid();
    }
    const min = number(item.minSelections);
    const max = number(item.maxSelections);
    if (
      !Number.isInteger(min) ||
      !Number.isInteger(max) ||
      min < 1 ||
      max > 5 ||
      min > max
    ) {
      invalid();
    }
    const clock = (rawClock: unknown) => {
      const result = text(rawClock, 5);
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(result)) invalid();
      return result;
    };
    return {
      id: text(item.id, 128),
      label: text(item.label, 200),
      kind: kind as SuggestedChatAction['kind'],
      options: list(item.options, 80).map((rawOption) => {
        const option = record(rawOption);
        return {
          id: text(option.id, 128),
          label: text(option.label, 400),
        };
      }),
      minSelections: min,
      maxSelections: max,
      ...(item.start === undefined ? {} : { start: clock(item.start) }),
      ...(item.end === undefined ? {} : { end: clock(item.end) }),
    };
  });
}

export function readChat(
  value: unknown,
  expectedIntent: TravelChatIntent,
  userId: string,
  expectedMode: 'planner' | 'search' | 'recommendation' = 'planner',
): ChatResult {
  const envelope = record(value);
  const temporarilyUnavailable =
    envelope.status === 'temporarily_unavailable' && envelope.trip == null;
  const allowedAlternativeIntent =
    (expectedMode !== 'planner' &&
      envelope.intent ===
        (expectedMode === 'search' ? 'place_search' : 'recommendation')) ||
    (temporarilyUnavailable && envelope.intent === null) ||
    (expectedIntent === 'recommendation' && envelope.intent === 'general_chat') ||
    (expectedIntent === 'trip_planning' &&
      typeof envelope.intent === 'string' &&
      plannerEnvelopeIntents.has(envelope.intent));
  if (
    envelope.intent !== undefined &&
    envelope.intent !== expectedIntent &&
    !allowedAlternativeIntent
  )
    invalid();
  const intent: TravelChatIntent = expectedIntent;
  if (temporarilyUnavailable) {
    throw new TravelAiException(
      envelope.failure_code === 'ROUTING_UNAVAILABLE'
        ? 'routing'
        : envelope.failure_code === 'LLM_UNAVAILABLE'
          ? 'gemini'
        : 'unavailable',
    );
  }
  const source = chatMessageSource(envelope.message_source);
  const discovery =
    envelope.discovery === undefined
      ? undefined
      : (() => {
          const result = record(envelope.discovery);
          if (expectedMode === 'planner' || result.mode !== expectedMode) {
            invalid();
          }
          return {
            mode: expectedMode as 'search' | 'recommendation',
            items: readRecommendationItems(result.pois),
          };
        })();
  const common = {
    conversationId: text(envelope.conversation_id, 128),
    status: text(envelope.status, 80),
    message: text(envelope.message, 5000),
    ...(envelope.suggested_actions === undefined
      ? {}
      : { suggestedActions: readSuggestedActions(envelope.suggested_actions) }),
    ...(discovery ? { discovery } : {}),
    messageSource: source,
    degraded: boolean(envelope.degraded ?? false),
  };
  if (intent === 'recommendation') {
    return {
      ...common,
      intent,
      recommendations:
        discovery?.items ?? readRecommendationItems(envelope.pois ?? []),
      preview: null,
    };
  }
  return {
    ...common,
    intent,
    recommendations: [],
    preview:
      envelope.trip === null || envelope.trip === undefined
        ? null
        : readPreviewResult(envelope.trip, userId),
  };
}

export function readPreview(value: unknown, userId: string): PlanPreview {
  const envelope = record(value);
  const id = text(envelope.draft_id, 128);
  return readPreviewResult(envelope.result, userId, id);
}

function readPreviewResult(
  value: unknown,
  userId: string,
  expectedId?: string,
): PlanPreview {
  const result = record(value);
  const id = expectedId ?? text(result.draft_id ?? result.trip_id, 128);
  if (
    result.user_id !== userId ||
    result.trip_id !== id ||
    result.preview_only !== true ||
    result.saved !== false ||
    result.timezone !== 'Asia/Ho_Chi_Minh' ||
    (result.status !== 'planned' && result.status !== 'partial')
  )
    invalid();

  const rawDays = list(result.days, 14);
  const routingNumber = (rawMetric: unknown): number | null => {
    if (rawMetric === undefined || rawMetric === null) return null;
    const metric = number(rawMetric);
    if (metric < 0) invalid();
    return metric;
  };
  let distanceSum = 0;
  let hasDistance = false;
  const days = rawDays.map((item) => {
    const day = record(item);
    const totalDistanceKm = routingNumber(day.total_distance_km);
    const totalTravelMinutes = routingNumber(day.total_travel_minutes);
    if (totalDistanceKm !== null) {
      distanceSum += totalDistanceKm;
      hasDistance = true;
    }
    const returnLeg =
      day.return_leg == null
        ? null
        : (() => {
            const leg = record(day.return_leg);
            return {
              distanceKm: routingNumber(leg.distance_km),
              travelMinutes: routingNumber(
                leg.duration_minutes ?? leg.travel_minutes,
              ),
            };
          })();
    return {
      date: text(day.date, 10),
      totalDistanceKm,
      totalTravelMinutes,
      returnLeg,
      activities: list(day.activities, 30).map((rawActivity) => {
        const activity = record(rawActivity);
        return {
          placeId: text(activity.place_id, 128),
          start: text(activity.start_time, 35),
          end: text(activity.end_time, 35),
          notes: texts(activity.notes, 50, 1000),
          distanceKmFromPrevious: routingNumber(
            activity.distance_from_previous_km,
          ),
          travelMinutesFromPrevious: routingNumber(
            activity.travel_time_from_previous,
          ),
        };
      }),
    };
  });

  const city =
    typeof result.city === 'string' && result.city.trim()
      ? text(result.city, 120)
      : undefined;
  const version =
    typeof result.version === 'number' &&
    Number.isInteger(result.version) &&
    result.version >= 1
      ? result.version
      : undefined;
  const lastEdit =
    result.last_edit && typeof result.last_edit === 'object'
      ? (result.last_edit as Record<string, unknown>)
      : null;
  const changedDay =
    lastEdit &&
    typeof lastEdit.day === 'number' &&
    Number.isInteger(lastEdit.day) &&
    lastEdit.day >= 1
      ? lastEdit.day
      : null;

  return {
    id,
    city,
    version,
    changedDay,
    totalDistanceKm: hasDistance ? Math.round(distanceSum * 10) / 10 : null,
    startDate: text(result.start_date, 10),
    partySize: number(result.party_size),
    summary: text(result.summary, 2000),
    warnings: texts(result.warnings, 150, 1000),
    days,
  };
}
