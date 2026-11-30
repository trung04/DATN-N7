import { TravelAiException } from '../../../exceptions/travel-ai.exceptions';
import type { TravelChatReply } from '../../../interfaces/travel-chat.integration';

export function readChat(value: unknown, userId: string): TravelChatReply {
  const envelope = record(value);
  const nested = envelope.result ? record(envelope.result) : {};
  const reply: TravelChatReply = {
    conversationId: text(envelope.conversation_id, 128),
    message: text(envelope.message ?? nested.answer, 5000),
    status: typeof envelope.status === 'string' ? text(envelope.status, 80) : 'answered',
    saved: envelope.status === 'saved',
  };
  if (!envelope.trip) return reply;
  const trip = record(envelope.trip);
  if (trip.user_id !== userId || trip.preview_only !== true || trip.timezone !== 'Asia/Ho_Chi_Minh') invalid();
  const version = number(trip.version);
  const partySize = number(trip.party_size);
  if (!Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(partySize) || partySize < 1 || partySize > 100) invalid();
  const clock = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?\+07:00$/;
  const days = list(trip.days, 14).map(item => {
    const day = record(item);
    const date = text(day.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) invalid();
    let previousEnd = '';
    const activities = list(day.activities, 30).map(item => {
      const activity = record(item);
      const start = text(activity.start_time, 35), end = text(activity.end_time, 35);
      const latitude = number(activity.latitude), longitude = number(activity.longitude);
      if (!clock.test(start) || !clock.test(end) || !start.startsWith(date) || !end.startsWith(date) ||
          start >= end || previousEnd > start || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) invalid();
      previousEnd = end;
      return { placeId: text(activity.place_id, 128), name: text(activity.name, 300),
        latitude, longitude, start, end, note: texts(activity.notes, 50, 1000).join(' ') };
    });
    return { date, activities };
  });
  if (!days.length || days.some((day, i) => i > 0 && day.date <= days[i - 1].date)) invalid();
  const startDate = text(trip.start_date, 10);
  if (startDate !== days[0].date) invalid();
  reply.plan = { id: text(trip.draft_id, 128), version, city: text(trip.city, 120), startDate,
    partySize, summary: text(trip.summary, 2000), warnings: texts(trip.warnings, 150, 1000), days };
  return reply;
}
import type {
  PlaceSearchInput,
  PlaceSearchPage,
  PlanPreview,
  Recommendation,
} from '../../../interfaces/travel-ai.integration';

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
    result.retrieval !== 'local_exact_bge_bm25_rrf'
  )
    invalid();

  const rows = list(result.results, input.limit).map(record);
  const ids = rows.map((row) => text(row.place_id, 128));
  if (
    ids.length !== Math.min(input.limit, Math.max(0, total - input.offset)) ||
    new Set(ids).size !== ids.length
  )
    invalid();
  return {
    ids,
    total,
    usedSemanticRanking: rows.some(
      (row) => typeof row.semantic_score === 'number',
    ),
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

export function readPreview(value: unknown, userId: string): PlanPreview {
  const envelope = record(value);
  const result = record(envelope.result);
  const id = text(envelope.draft_id, 128);
  if (
    result.user_id !== userId ||
    result.trip_id !== id ||
    result.preview_only !== true ||
    result.saved !== false ||
    result.timezone !== 'Asia/Ho_Chi_Minh' ||
    (result.status !== 'planned' && result.status !== 'partial')
  )
    invalid();

  return {
    id,
    startDate: text(result.start_date, 10),
    partySize: number(result.party_size),
    summary: text(result.summary, 2000),
    warnings: texts(result.warnings, 150, 1000),
    days: list(result.days, 10).map((item) => {
      const day = record(item);
      return {
        date: text(day.date, 10),
        activities: list(day.activities, 3).map((item) => {
          const activity = record(item);
          return {
            placeId: text(activity.place_id, 128),
            start: text(activity.start_time, 35),
            end: text(activity.end_time, 35),
            notes: texts(activity.notes, 50, 1000),
          };
        }),
      };
    }),
  };
}
