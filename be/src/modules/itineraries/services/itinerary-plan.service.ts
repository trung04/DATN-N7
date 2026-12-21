import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import { ActivityEntity } from '../../activities/entities/activity.entity';
import {
  ActivityScheduleConflictException,
  ActivityOutsideStopoverException,
  InvalidActivityTimeRangeException,
} from '../../activities/exceptions/activity.exceptions';
import { ActivityMapper } from '../../activities/mappers/activity.mapper';
import { PlaceEntity, PlaceStatus } from '../../places/entities/place.entity';
import { StopoverEntity } from '../../stopovers/entities/stopover.entity';
import {
  InvalidStopoverTimeRangeException,
  StopoverDailyLimitException,
  StopoverOutsideItineraryException,
  StopoverScheduleConflictException,
} from '../../stopovers/exceptions/stopover.exceptions';
import { StopoverMapper } from '../../stopovers/mappers/stopover.mapper';
import { UsersService } from '../../users/services/users.service';
import {
  PlanActivityItemRequest,
  PlanStopoverItemRequest,
  SaveItineraryPlanRequest,
} from '../dtos/requests/save-itinerary-plan.request';
import type { ItineraryPlanResponse } from '../dtos/responses/itinerary-plan.response';
import { ItineraryEntity, ItineraryStatus } from '../entities/itinerary.entity';
import {
  InvalidItineraryDateRangeException,
  ItineraryNotFoundException,
} from '../exceptions/itinerary.exceptions';
import { ItineraryMapper } from '../mappers/itinerary.mapper';
import { validateAndNormalizeRoutingSummary } from '../types/itinerary-routing-summary';

const MAX_STOPOVERS_PER_DAY = 10;
const INSERT_BATCH_SIZE = 500;

const STOPOVER_RETURNING_COLUMNS = [
  'id',
  'itinerary_id',
  'place_id',
  'custom_name',
  'custom_address',
  'latitude',
  'longitude',
  'stop_order',
  'arrival_time',
  'departure_time',
  'description',
  'created_at',
  'updated_at',
  'deleted_at',
];

const ACTIVITY_RETURNING_COLUMNS = [
  'id',
  'stopover_id',
  'activity_order',
  'name',
  'description',
  'start_time',
  'end_time',
  'estimated_cost',
  'currency',
  'created_at',
  'updated_at',
  'deleted_at',
];

interface RawStopoverRow {
  id: string;
  itinerary_id: string;
  place_id: string | null;
  custom_name: string | null;
  custom_address: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
  stop_order: number | string;
  arrival_time: Date | string;
  departure_time: Date | string;
  description: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  deleted_at: Date | string | null;
}

interface RawActivityRow {
  id: string;
  stopover_id: string;
  activity_order: number | string;
  name: string;
  description: string | null;
  start_time: Date | string;
  end_time: Date | string;
  estimated_cost: number | string | null;
  currency: string;
  created_at: Date | string;
  updated_at: Date | string;
  deleted_at: Date | string | null;
}

interface NormalizedActivity {
  activityOrder: number;
  name: string;
  description: string | null;
  startTime: Date;
  endTime: Date;
  estimatedCost: number | null;
  currency: string;
}

interface NormalizedStopover {
  placeId: string | null;
  customName: string | null;
  customAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  stopOrder: number;
  arrivalTime: Date;
  departureTime: Date;
  description: string | null;
  activities: NormalizedActivity[];
}

@Injectable()
export class ItineraryPlanService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly usersService: UsersService,
  ) {}

  async createPlan(
    touristUserId: string,
    input: SaveItineraryPlanRequest,
  ): Promise<ItineraryPlanResponse> {
    await this.usersService.findById(touristUserId);
    this.assertDateRange(input.startDate, input.endDate);
    const timezone = input.timezone || 'Asia/Ho_Chi_Minh';
    const normalizedStopovers = this.validateAndNormalizeStopovers(
      input.startDate,
      input.endDate,
      timezone,
      input.stopovers,
    );
    const routingSummary = validateAndNormalizeRoutingSummary(
      input.routingSummary,
    );

    return this.dataSource.transaction(async (manager) => {
      await this.assertActivePlaces(manager, normalizedStopovers);

      const itineraryRepo = manager.getRepository(ItineraryEntity);
      const stopoverRepo = manager.getRepository(StopoverEntity);
      const activityRepo = manager.getRepository(ActivityEntity);

      const itinerary = await itineraryRepo.save(
        itineraryRepo.create({
          touristUserId,
          name: input.name.trim(),
          destinationCity: input.destinationCity.trim(),
          description: this.normalizeNullable(input.description),
          startDate: input.startDate,
          endDate: input.endDate,
          timezone,
          adultCount: input.adultCount,
          childCount: input.childCount,
          budget: input.budget ?? null,
          currency: (input.currency || 'VND').trim().toUpperCase(),
          status: input.status ?? ItineraryStatus.SAVED,
          isAiGenerated: input.isAiGenerated ?? false,
          routingSummary,
        }),
      );

      const { stopovers, activities } = await this.insertStopoversAndActivities(
        stopoverRepo,
        activityRepo,
        itinerary.id,
        normalizedStopovers,
      );

      return {
        itinerary: ItineraryMapper.toResponse(itinerary),
        stopovers: stopovers.map((item) => StopoverMapper.toResponse(item)),
        activities: activities.map((item) => ActivityMapper.toResponse(item)),
      };
    });
  }

  async replacePlan(
    itineraryId: string,
    touristUserId: string,
    input: SaveItineraryPlanRequest,
  ): Promise<ItineraryPlanResponse> {
    this.assertDateRange(input.startDate, input.endDate);
    const timezone = input.timezone || 'Asia/Ho_Chi_Minh';
    const normalizedStopovers = this.validateAndNormalizeStopovers(
      input.startDate,
      input.endDate,
      timezone,
      input.stopovers,
    );
    const routingSummary = validateAndNormalizeRoutingSummary(
      input.routingSummary,
    );

    return this.dataSource.transaction(async (manager) => {
      const itineraryRepo = manager.getRepository(ItineraryEntity);
      const stopoverRepo = manager.getRepository(StopoverEntity);
      const activityRepo = manager.getRepository(ActivityEntity);

      const itinerary = await itineraryRepo.findOne({
        where: { id: itineraryId, deletedAt: IsNull() },
      });
      if (!itinerary || itinerary.touristUserId !== touristUserId) {
        throw new ItineraryNotFoundException(itineraryId);
      }

      if (
        input.expectedUpdatedAt &&
        itinerary.updatedAt.toISOString() !==
          new Date(input.expectedUpdatedAt).toISOString()
      ) {
        throw new ConflictException(
          'Lịch trình đã thay đổi từ một phiên khác. Hãy tải lại bản mới nhất trước khi lưu.',
        );
      }

      await this.assertActivePlaces(manager, normalizedStopovers);

      const existingStopovers = await stopoverRepo.find({
        where: { itineraryId, deletedAt: IsNull() },
        select: { id: true },
      });
      const existingStopoverIds = existingStopovers.map((item) => item.id);
      const now = new Date();
      if (existingStopoverIds.length > 0) {
        await activityRepo.update(
          { stopoverId: In(existingStopoverIds), deletedAt: IsNull() },
          { deletedAt: now },
        );
        await stopoverRepo.update(
          { id: In(existingStopoverIds), deletedAt: IsNull() },
          { deletedAt: now },
        );
      }

      itinerary.name = input.name.trim();
      itinerary.destinationCity = input.destinationCity.trim();
      itinerary.description = this.normalizeNullable(input.description);
      itinerary.startDate = input.startDate;
      itinerary.endDate = input.endDate;
      itinerary.timezone = timezone;
      itinerary.adultCount = input.adultCount;
      itinerary.childCount = input.childCount;
      itinerary.budget = input.budget ?? null;
      itinerary.currency = (input.currency || 'VND').trim().toUpperCase();
      itinerary.status = input.status ?? itinerary.status;
      if (input.isAiGenerated !== undefined) {
        itinerary.isAiGenerated = input.isAiGenerated;
      }
      itinerary.routingSummary =
        input.routingSummary === undefined ? null : routingSummary;
      itinerary.updatedAt = now;
      const updateResult = await itineraryRepo
        .createQueryBuilder()
        .update(ItineraryEntity)
        .set({
          name: itinerary.name,
          destinationCity: itinerary.destinationCity,
          description: itinerary.description,
          startDate: itinerary.startDate,
          endDate: itinerary.endDate,
          timezone: itinerary.timezone,
          adultCount: itinerary.adultCount,
          childCount: itinerary.childCount,
          budget: itinerary.budget,
          currency: itinerary.currency,
          status: itinerary.status,
          isAiGenerated: itinerary.isAiGenerated,
          routingSummary: itinerary.routingSummary,
          updatedAt: itinerary.updatedAt,
        })
        .where('id = :id', { id: itineraryId })
        .returning(['updated_at'])
        .execute();
      const updatedAtRaw = (
        updateResult.raw as Array<{ updated_at?: Date | string }> | undefined
      )?.[0]?.updated_at;
      if (updatedAtRaw !== undefined) {
        itinerary.updatedAt = this.toDate(updatedAtRaw);
      }
      const savedItinerary = itinerary;

      const { stopovers, activities } = await this.insertStopoversAndActivities(
        stopoverRepo,
        activityRepo,
        savedItinerary.id,
        normalizedStopovers,
      );

      return {
        itinerary: ItineraryMapper.toResponse(savedItinerary),
        stopovers: stopovers.map((item) => StopoverMapper.toResponse(item)),
        activities: activities.map((item) => ActivityMapper.toResponse(item)),
      };
    });
  }

  private async insertStopoversAndActivities(
    stopoverRepo: ReturnType<DataSource['manager']['getRepository']>,
    activityRepo: ReturnType<DataSource['manager']['getRepository']>,
    itineraryId: string,
    normalizedStopovers: NormalizedStopover[],
  ): Promise<{ stopovers: StopoverEntity[]; activities: ActivityEntity[] }> {
    if (normalizedStopovers.length === 0) {
      return { stopovers: [], activities: [] };
    }

    const stopoverRowsToInsert = normalizedStopovers.map((stop) => ({
      itineraryId,
      placeId: stop.placeId,
      customName: stop.customName,
      customAddress: stop.customAddress,
      latitude: stop.latitude,
      longitude: stop.longitude,
      stopOrder: stop.stopOrder,
      arrivalTime: stop.arrivalTime,
      departureTime: stop.departureTime,
      description: stop.description,
    }));

    const savedStopovers: StopoverEntity[] = [];
    for (const chunk of this.chunkArray(
      stopoverRowsToInsert,
      INSERT_BATCH_SIZE,
    )) {
      const insertResult = await stopoverRepo
        .createQueryBuilder()
        .insert()
        .into(StopoverEntity)
        .values(chunk)
        .returning(STOPOVER_RETURNING_COLUMNS)
        .execute();
      const rawRows = (insertResult.raw as RawStopoverRow[] | undefined) ?? [];
      for (const row of rawRows) {
        savedStopovers.push(this.mapRawStopoverRow(row));
      }
    }

    savedStopovers.sort((a, b) => a.stopOrder - b.stopOrder);

    const stopoverIdByOrder = new Map<number, string>();
    const stopOrderById = new Map<string, number>();
    for (const stop of savedStopovers) {
      stopoverIdByOrder.set(stop.stopOrder, stop.id);
      stopOrderById.set(stop.id, stop.stopOrder);
    }

    const activityRowsToInsert = normalizedStopovers.flatMap((stop) => {
      const stopoverId = stopoverIdByOrder.get(stop.stopOrder);
      if (!stopoverId) {
        throw new Error(
          `Missing inserted stopover id for stopOrder=${stop.stopOrder}`,
        );
      }
      return stop.activities.map((act) => ({
        stopoverId,
        activityOrder: act.activityOrder,
        name: act.name,
        description: act.description,
        startTime: act.startTime,
        endTime: act.endTime,
        estimatedCost: act.estimatedCost,
        currency: act.currency,
      }));
    });

    const savedActivities: ActivityEntity[] = [];
    if (activityRowsToInsert.length > 0) {
      for (const chunk of this.chunkArray(
        activityRowsToInsert,
        INSERT_BATCH_SIZE,
      )) {
        const insertResult = await activityRepo
          .createQueryBuilder()
          .insert()
          .into(ActivityEntity)
          .values(chunk)
          .returning(ACTIVITY_RETURNING_COLUMNS)
          .execute();
        const rawRows =
          (insertResult.raw as RawActivityRow[] | undefined) ?? [];
        for (const row of rawRows) {
          savedActivities.push(this.mapRawActivityRow(row));
        }
      }

      savedActivities.sort((a, b) => {
        const byStop =
          (stopOrderById.get(a.stopoverId) ?? 0) -
          (stopOrderById.get(b.stopoverId) ?? 0);
        return byStop !== 0 ? byStop : a.activityOrder - b.activityOrder;
      });
    }

    return { stopovers: savedStopovers, activities: savedActivities };
  }

  private mapRawStopoverRow(row: RawStopoverRow): StopoverEntity {
    return Object.assign(new StopoverEntity(), {
      id: row.id,
      itineraryId: row.itinerary_id,
      placeId: row.place_id,
      customName: row.custom_name,
      customAddress: row.custom_address,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      stopOrder: Number(row.stop_order),
      arrivalTime: this.toDate(row.arrival_time),
      departureTime: this.toDate(row.departure_time),
      description: row.description,
      createdAt: this.toDate(row.created_at),
      updatedAt: this.toDate(row.updated_at),
      deletedAt: row.deleted_at === null ? null : this.toDate(row.deleted_at),
    });
  }

  private mapRawActivityRow(row: RawActivityRow): ActivityEntity {
    return Object.assign(new ActivityEntity(), {
      id: row.id,
      stopoverId: row.stopover_id,
      activityOrder: Number(row.activity_order),
      name: row.name,
      description: row.description,
      startTime: this.toDate(row.start_time),
      endTime: this.toDate(row.end_time),
      estimatedCost:
        row.estimated_cost === null ? null : Number(row.estimated_cost),
      currency: row.currency,
      createdAt: this.toDate(row.created_at),
      updatedAt: this.toDate(row.updated_at),
      deletedAt: row.deleted_at === null ? null : this.toDate(row.deleted_at),
    });
  }

  private toDate(value: Date | string): Date {
    return value instanceof Date ? value : new Date(value);
  }

  private chunkArray<T>(items: T[], chunkSize: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += chunkSize) {
      chunks.push(items.slice(i, i + chunkSize));
    }
    return chunks;
  }

  private async assertActivePlaces(
    manager: DataSource['manager'],
    stopovers: NormalizedStopover[],
  ): Promise<void> {
    const placeIds = [
      ...new Set(
        stopovers
          .map((item) => item.placeId)
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    if (placeIds.length === 0) return;

    const placeRepo = manager.getRepository(PlaceEntity);
    const activePlaces = await placeRepo.find({
      where: {
        id: In(placeIds),
        status: PlaceStatus.ACTIVE,
        deletedAt: IsNull(),
      },
      select: { id: true },
    });
    const activeIds = new Set(activePlaces.map((item) => item.id));
    const missing = placeIds.find((id) => !activeIds.has(id));
    if (missing) {
      throw new BadRequestException(
        `Địa điểm (${missing}) không tồn tại hoặc đã ngừng hoạt động.`,
      );
    }
  }

  private validateAndNormalizeStopovers(
    startDate: string,
    endDate: string,
    timezone: string,
    rawStopovers: PlanStopoverItemRequest[],
  ): NormalizedStopover[] {
    const sorted = [...rawStopovers].sort((a, b) => {
      const byTime =
        new Date(a.arrivalTime).getTime() - new Date(b.arrivalTime).getTime();
      return byTime !== 0 ? byTime : a.stopOrder - b.stopOrder;
    });

    const normalized: NormalizedStopover[] = [];
    const perDateCount = new Map<string, number>();

    for (const [index, stop] of sorted.entries()) {
      const arrivalTime = new Date(stop.arrivalTime);
      const departureTime = new Date(stop.departureTime);
      if (
        Number.isNaN(arrivalTime.getTime()) ||
        Number.isNaN(departureTime.getTime()) ||
        departureTime <= arrivalTime
      ) {
        throw new InvalidStopoverTimeRangeException();
      }

      const arrivalDate = this.dateInTimeZone(arrivalTime, timezone);
      const departureDate = this.dateInTimeZone(departureTime, timezone);
      if (arrivalDate < startDate || departureDate > endDate) {
        throw new StopoverOutsideItineraryException();
      }

      const overlap = normalized.find(
        (existing) =>
          arrivalTime < existing.departureTime &&
          existing.arrivalTime < departureTime,
      );
      if (overlap) {
        throw new StopoverScheduleConflictException(
          `stopOrder:${overlap.stopOrder}`,
        );
      }

      for (const date of this.occupiedDates(
        arrivalTime,
        departureTime,
        timezone,
      )) {
        const nextCount = (perDateCount.get(date) ?? 0) + 1;
        if (nextCount > MAX_STOPOVERS_PER_DAY) {
          throw new StopoverDailyLimitException(date, MAX_STOPOVERS_PER_DAY);
        }
        perDateCount.set(date, nextCount);
      }

      const placeId = stop.placeId ?? null;
      const customName = placeId ? null : this.normalizeNullable(stop.customName);
      const customAddress = placeId
        ? null
        : this.normalizeNullable(stop.customAddress);
      const latitude = placeId ? null : (stop.latitude ?? null);
      const longitude = placeId ? null : (stop.longitude ?? null);

      if (!placeId && (!customName || latitude === null || longitude === null)) {
        throw new BadRequestException(
          'Điểm dừng tùy chỉnh cần tên và tọa độ hợp lệ.',
        );
      }

      const activities = this.validateAndNormalizeActivities(
        arrivalTime,
        departureTime,
        stop.activities ?? [],
      );

      normalized.push({
        placeId,
        customName,
        customAddress,
        latitude,
        longitude,
        stopOrder: index + 1,
        arrivalTime,
        departureTime,
        description: this.normalizeNullable(stop.description),
        activities,
      });
    }

    return normalized;
  }

  private validateAndNormalizeActivities(
    stopArrival: Date,
    stopDeparture: Date,
    rawActivities: PlanActivityItemRequest[],
  ): NormalizedActivity[] {
    const sorted = [...rawActivities].sort((a, b) => {
      const byTime =
        new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
      return byTime !== 0 ? byTime : a.activityOrder - b.activityOrder;
    });

    const normalized: NormalizedActivity[] = [];
    for (const [index, act] of sorted.entries()) {
      const startTime = new Date(act.startTime);
      const endTime = new Date(act.endTime);
      if (
        Number.isNaN(startTime.getTime()) ||
        Number.isNaN(endTime.getTime()) ||
        endTime <= startTime
      ) {
        throw new InvalidActivityTimeRangeException();
      }
      if (startTime < stopArrival || endTime > stopDeparture) {
        throw new ActivityOutsideStopoverException();
      }
      const overlap = normalized.find(
        (existing) =>
          startTime < existing.endTime && existing.startTime < endTime,
      );
      if (overlap) {
        throw new ActivityScheduleConflictException(
          `activityOrder:${overlap.activityOrder}`,
        );
      }
      normalized.push({
        activityOrder: index + 1,
        name: act.name.trim(),
        description: this.normalizeNullable(act.description),
        startTime,
        endTime,
        estimatedCost: act.estimatedCost ?? null,
        currency: (act.currency || 'VND').trim().toUpperCase(),
      });
    }
    return normalized;
  }

  private assertDateRange(startDate: string, endDate: string): void {
    if (endDate < startDate) throw new InvalidItineraryDateRangeException();
  }

  private occupiedDates(start: Date, end: Date, timezone: string): string[] {
    const first = this.dateInTimeZone(start, timezone);
    const last = this.dateInTimeZone(new Date(end.getTime() - 1), timezone);
    const current = new Date(`${first}T00:00:00.000Z`);
    const dates: string[] = [];
    while (current.toISOString().slice(0, 10) <= last) {
      dates.push(current.toISOString().slice(0, 10));
      current.setUTCDate(current.getUTCDate() + 1);
    }
    return dates;
  }

  private dateInTimeZone(value: Date, timezone: string): string {
    const parts = new Map(
      new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(value)
        .map((part) => [part.type, part.value]),
    );
    return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
  }

  private normalizeNullable(value?: string | null): string | null {
    if (value === undefined || value === null) return null;
    return value.trim() || null;
  }
}
