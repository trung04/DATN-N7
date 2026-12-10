import { BadRequestException } from '@nestjs/common';

export type RoutingProfile = 'driving' | 'walking' | 'cycling';
export type RoutingSummarySource = 'mapbox_directions' | 'ai_preview';

export interface ItineraryRoutingLeg {
  fromOrder: number;
  toOrder: number;
  distanceKm: number;
  durationMinutes: number;
}

export interface ItineraryRoutingReturnLeg {
  distanceKm: number | null;
  durationMinutes: number | null;
}

export interface ItineraryRoutingGeometry {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface ItineraryRoutingDaySummary {
  date: string;
  profile: RoutingProfile;
  source: RoutingSummarySource;
  signature: string;
  stopCount: number;
  totalDistanceKm: number | null;
  totalTravelMinutes: number | null;
  legs: ItineraryRoutingLeg[];
  returnLeg?: ItineraryRoutingReturnLeg | null;
  geometry: ItineraryRoutingGeometry | null;
  warnings?: string[];
}

export interface ItineraryRoutingSummary {
  version: 1;
  defaultProfile: RoutingProfile;
  calculatedAt: string;
  totalDistanceKm: number | null;
  totalTravelMinutes: number | null;
  days: ItineraryRoutingDaySummary[];
}

export interface SignatureStopInput {
  stopOrder: number;
  latitude: number;
  longitude: number;
}

const MAX_DAYS = 14;
const MAX_COORDS_PER_DAY = 500;
const MAX_LEGS_PER_DAY = 20;
const MAX_WARNINGS_PER_DAY = 20;
const MAX_SUMMARY_BYTES = 256 * 1024;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PROFILES = new Set<RoutingProfile>(['driving', 'walking', 'cycling']);
const SOURCES = new Set<RoutingSummarySource>([
  'mapbox_directions',
  'ai_preview',
]);

/**
 * Deterministic per-day signature derived strictly from transport profile and
 * ordered (stopOrder, round(lat, 5), round(lng, 5)) tuples. Never uses frontend
 * temporary IDs so saved DB summaries match reloaded UUID stopovers cleanly.
 */
export function computeDayRoutingSignature(
  profile: RoutingProfile,
  stops: readonly SignatureStopInput[],
): string {
  const ordered = [...stops].sort((a, b) => a.stopOrder - b.stopOrder);
  const parts = ordered.map(
    (s) =>
      `${s.stopOrder}:${s.latitude.toFixed(5)},${s.longitude.toFixed(5)}`,
  );
  return `${profile}|${parts.join(';')}`;
}

function assertNonNegativeNumber(
  value: unknown,
  label: string,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return Math.round(value * 100) / 100;
}

function assertOptionalNonNegativeNumber(
  value: unknown,
  label: string,
): number | null {
  if (value === undefined || value === null) return null;
  return assertNonNegativeNumber(value, label);
}

export function validateAndNormalizeRoutingSummary(
  raw: unknown,
): ItineraryRoutingSummary | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequestException('routingSummary phải là đối tượng JSON hợp lệ.');
  }

  const serialized = JSON.stringify(raw);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_SUMMARY_BYTES) {
    throw new BadRequestException(
      'routingSummary vượt quá dung lượng tối đa 256 KB.',
    );
  }

  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new BadRequestException('routingSummary.version phải bằng 1.');
  }
  if (!PROFILES.has(obj.defaultProfile as RoutingProfile)) {
    throw new BadRequestException('routingSummary.defaultProfile không hợp lệ.');
  }
  if (
    typeof obj.calculatedAt !== 'string' ||
    !obj.calculatedAt.trim() ||
    obj.calculatedAt.length > 40 ||
    Number.isNaN(Date.parse(obj.calculatedAt))
  ) {
    throw new BadRequestException('routingSummary.calculatedAt không hợp lệ.');
  }
  if (!Array.isArray(obj.days) || obj.days.length > MAX_DAYS) {
    throw new BadRequestException(
      `routingSummary.days phải là mảng tối đa ${MAX_DAYS} ngày.`,
    );
  }

  const seenDates = new Set<string>();
  const days: ItineraryRoutingDaySummary[] = obj.days.map((rawDay, idx) => {
    if (!rawDay || typeof rawDay !== 'object' || Array.isArray(rawDay)) {
      throw new BadRequestException(`routingSummary.days[${idx}] không hợp lệ.`);
    }
    const day = rawDay as Record<string, unknown>;
    if (typeof day.date !== 'string' || !DATE_REGEX.test(day.date)) {
      throw new BadRequestException(
        `routingSummary.days[${idx}].date phải theo định dạng YYYY-MM-DD.`,
      );
    }
    if (seenDates.has(day.date)) {
      throw new BadRequestException(
        `routingSummary.days chứa ngày trùng lặp ${day.date}.`,
      );
    }
    seenDates.add(day.date);

    if (!PROFILES.has(day.profile as RoutingProfile)) {
      throw new BadRequestException(
        `routingSummary.days[${idx}].profile không hợp lệ.`,
      );
    }
    if (!SOURCES.has(day.source as RoutingSummarySource)) {
      throw new BadRequestException(
        `routingSummary.days[${idx}].source không hợp lệ.`,
      );
    }
    if (
      typeof day.signature !== 'string' ||
      !day.signature.trim() ||
      day.signature.length > 512
    ) {
      throw new BadRequestException(
        `routingSummary.days[${idx}].signature không hợp lệ.`,
      );
    }
    if (
      typeof day.stopCount !== 'number' ||
      !Number.isInteger(day.stopCount) ||
      day.stopCount < 0 ||
      day.stopCount > 30
    ) {
      throw new BadRequestException(
        `routingSummary.days[${idx}].stopCount không hợp lệ.`,
      );
    }
    if (!Array.isArray(day.legs) || day.legs.length > MAX_LEGS_PER_DAY) {
      throw new BadRequestException(
        `routingSummary.days[${idx}].legs không hợp lệ.`,
      );
    }
    const legs: ItineraryRoutingLeg[] = day.legs.map((rawLeg, legIdx) => {
      if (!rawLeg || typeof rawLeg !== 'object' || Array.isArray(rawLeg)) {
        throw new BadRequestException(
          `routingSummary.days[${idx}].legs[${legIdx}] không hợp lệ.`,
        );
      }
      const leg = rawLeg as Record<string, unknown>;
      if (
        typeof leg.fromOrder !== 'number' ||
        !Number.isInteger(leg.fromOrder) ||
        leg.fromOrder < 1 ||
        typeof leg.toOrder !== 'number' ||
        !Number.isInteger(leg.toOrder) ||
        leg.toOrder < 1
      ) {
        throw new BadRequestException(
          `routingSummary.days[${idx}].legs[${legIdx}] thứ tự điểm không hợp lệ.`,
        );
      }
      return {
        fromOrder: leg.fromOrder,
        toOrder: leg.toOrder,
        distanceKm: assertNonNegativeNumber(
          leg.distanceKm,
          `days[${idx}].legs[${legIdx}].distanceKm`,
        ),
        durationMinutes: assertNonNegativeNumber(
          leg.durationMinutes,
          `days[${idx}].legs[${legIdx}].durationMinutes`,
        ),
      };
    });

    let returnLeg: ItineraryRoutingReturnLeg | null = null;
    if (day.returnLeg !== undefined && day.returnLeg !== null) {
      if (typeof day.returnLeg !== 'object' || Array.isArray(day.returnLeg)) {
        throw new BadRequestException(
          `routingSummary.days[${idx}].returnLeg không hợp lệ.`,
        );
      }
      const rl = day.returnLeg as Record<string, unknown>;
      returnLeg = {
        distanceKm: assertOptionalNonNegativeNumber(
          rl.distanceKm,
          `days[${idx}].returnLeg.distanceKm`,
        ),
        durationMinutes: assertOptionalNonNegativeNumber(
          rl.durationMinutes,
          `days[${idx}].returnLeg.durationMinutes`,
        ),
      };
    }

    let geometry: ItineraryRoutingGeometry | null = null;
    if (day.geometry !== undefined && day.geometry !== null) {
      if (typeof day.geometry !== 'object' || Array.isArray(day.geometry)) {
        throw new BadRequestException(
          `routingSummary.days[${idx}].geometry không hợp lệ.`,
        );
      }
      const geom = day.geometry as Record<string, unknown>;
      if (
        geom.type !== 'LineString' ||
        !Array.isArray(geom.coordinates) ||
        geom.coordinates.length < 2 ||
        geom.coordinates.length > MAX_COORDS_PER_DAY
      ) {
        throw new BadRequestException(
          `routingSummary.days[${idx}].geometry phải là LineString từ 2 đến ${MAX_COORDS_PER_DAY} tọa độ.`,
        );
      }
      const coordinates: [number, number][] = geom.coordinates.map(
        (pair, pairIdx) => {
          if (!Array.isArray(pair) || pair.length !== 2) {
            throw new BadRequestException(
              `routingSummary.days[${idx}].geometry.coordinates[${pairIdx}] không hợp lệ.`,
            );
          }
          const [lng, lat] = pair as [unknown, unknown];
          if (
            typeof lng !== 'number' ||
            !Number.isFinite(lng) ||
            lng < -180 ||
            lng > 180 ||
            typeof lat !== 'number' ||
            !Number.isFinite(lat) ||
            lat < -90 ||
            lat > 90
          ) {
            throw new BadRequestException(
              `routingSummary.days[${idx}].geometry.coordinates[${pairIdx}] vượt ngoài phạm vi tọa độ.`,
            );
          }
          return [
            Math.round(lng * 1e5) / 1e5,
            Math.round(lat * 1e5) / 1e5,
          ];
        },
      );
      geometry = { type: 'LineString', coordinates };
    }

    const warnings: string[] = [];
    if (day.warnings !== undefined) {
      if (
        !Array.isArray(day.warnings) ||
        day.warnings.length > MAX_WARNINGS_PER_DAY
      ) {
        throw new BadRequestException(
          `routingSummary.days[${idx}].warnings không hợp lệ.`,
        );
      }
      for (const w of day.warnings) {
        if (typeof w !== 'string' || w.length > 500) {
          throw new BadRequestException(
            `routingSummary.days[${idx}].warnings chứa phần tử không hợp lệ.`,
          );
        }
        if (w.trim()) warnings.push(w.trim());
      }
    }

    return {
      date: day.date,
      profile: day.profile as RoutingProfile,
      source: day.source as RoutingSummarySource,
      signature: day.signature.trim(),
      stopCount: day.stopCount,
      totalDistanceKm: assertOptionalNonNegativeNumber(
        day.totalDistanceKm,
        `days[${idx}].totalDistanceKm`,
      ),
      totalTravelMinutes: assertOptionalNonNegativeNumber(
        day.totalTravelMinutes,
        `days[${idx}].totalTravelMinutes`,
      ),
      legs,
      returnLeg,
      geometry,
      warnings,
    };
  });

  const hasDist = days.some((d) => d.totalDistanceKm !== null);
  const hasDur = days.some((d) => d.totalTravelMinutes !== null);
  const totalDistanceKm = hasDist
    ? Math.round(
        days.reduce((sum, d) => sum + (d.totalDistanceKm ?? 0), 0) * 100,
      ) / 100
    : assertOptionalNonNegativeNumber(
        obj.totalDistanceKm,
        'routingSummary.totalDistanceKm',
      );
  const totalTravelMinutes = hasDur
    ? Math.round(
        days.reduce((sum, d) => sum + (d.totalTravelMinutes ?? 0), 0) * 10,
      ) / 10
    : assertOptionalNonNegativeNumber(
        obj.totalTravelMinutes,
        'routingSummary.totalTravelMinutes',
      );

  return {
    version: 1,
    defaultProfile: obj.defaultProfile as RoutingProfile,
    calculatedAt: new Date(obj.calculatedAt).toISOString(),
    totalDistanceKm,
    totalTravelMinutes,
    days,
  };
}
