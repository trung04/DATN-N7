import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import { ActivityEntity } from '../../activities/entities/activity.entity';
import { ActivityMapper } from '../../activities/mappers/activity.mapper';
import { PlaceEntity, PlaceStatus } from '../../places/entities/place.entity';
import { StopoverEntity } from '../../stopovers/entities/stopover.entity';
import { StopoverMapper } from '../../stopovers/mappers/stopover.mapper';
import { UsersService } from '../../users/services/users.service';
import type { DuplicateItineraryRequest } from '../dtos/requests/duplicate-itinerary.request';
import type { ItineraryPlanResponse } from '../dtos/responses/itinerary-plan.response';
import type {
  ShareItineraryResponse,
  SharedItineraryResponse,
} from '../dtos/responses/share-itinerary.response';
import { ItineraryEntity, ItineraryStatus } from '../entities/itinerary.entity';
import {
  ItineraryNotFoundException,
  SharedItineraryNotFoundException,
} from '../exceptions/itinerary.exceptions';
import { ItineraryMapper } from '../mappers/itinerary.mapper';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseIsoDateUtc(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function formatIsoDateUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function diffDays(fromDate: string, toDate: string): number {
  return Math.round(
    (parseIsoDateUtc(toDate).getTime() - parseIsoDateUtc(fromDate).getTime()) /
      MS_PER_DAY,
  );
}

function shiftDateString(dateStr: string, deltaDays: number): string {
  if (deltaDays === 0) return dateStr;
  const date = parseIsoDateUtc(dateStr);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return formatIsoDateUtc(date);
}

function shiftTimestamp(timestamp: Date, deltaMs: number): Date {
  if (deltaMs === 0) return new Date(timestamp.getTime());
  return new Date(timestamp.getTime() + deltaMs);
}

function generateShareToken(): string {
  return randomBytes(24).toString('base64url');
}

function buildShareUrl(shareToken: string): string {
  return `/shared/itineraries/${shareToken}`;
}

@Injectable()
export class ItinerarySharingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly usersService: UsersService,
  ) {}

  async duplicate(
    itineraryId: string,
    touristUserId: string,
    input: DuplicateItineraryRequest = {},
  ): Promise<ItineraryPlanResponse> {
    await this.usersService.findById(touristUserId);
    return this.dataSource.transaction(async (manager) => {
      const source = await manager.getRepository(ItineraryEntity).findOne({
        where: { id: itineraryId, deletedAt: IsNull() },
      });
      if (!source || source.touristUserId !== touristUserId) {
        throw new ItineraryNotFoundException(itineraryId);
      }
      return this.cloneItineraryRecord(manager, source, touristUserId, input);
    });
  }

  async enableShare(
    itineraryId: string,
    touristUserId: string,
    regenerate = false,
  ): Promise<ShareItineraryResponse> {
    const repo = this.dataSource.getRepository(ItineraryEntity);
    const itinerary = await repo.findOne({
      where: { id: itineraryId, deletedAt: IsNull() },
    });
    if (!itinerary || itinerary.touristUserId !== touristUserId) {
      throw new ItineraryNotFoundException(itineraryId);
    }

    if (!itinerary.isShared || !itinerary.shareToken || regenerate) {
      itinerary.shareToken = generateShareToken();
      itinerary.isShared = true;
      itinerary.sharedAt = new Date();
      await repo.save(itinerary);
    }

    const sharedAt = itinerary.sharedAt ?? new Date();
    return {
      shareToken: itinerary.shareToken,
      shareUrl: buildShareUrl(itinerary.shareToken),
      isShared: true,
      sharedAt: sharedAt.toISOString(),
    };
  }

  async disableShare(
    itineraryId: string,
    touristUserId: string,
  ): Promise<void> {
    const repo = this.dataSource.getRepository(ItineraryEntity);
    const itinerary = await repo.findOne({
      where: { id: itineraryId, deletedAt: IsNull() },
    });
    if (!itinerary || itinerary.touristUserId !== touristUserId) {
      throw new ItineraryNotFoundException(itineraryId);
    }
    if (!itinerary.isShared && !itinerary.shareToken) return;
    itinerary.isShared = false;
    itinerary.shareToken = null;
    itinerary.sharedAt = null;
    await repo.save(itinerary);
  }

  async getSharedByToken(shareToken: string): Promise<SharedItineraryResponse> {
    const trimmed = shareToken.trim();
    if (!trimmed) throw new SharedItineraryNotFoundException();

    const itinerary = await this.dataSource
      .getRepository(ItineraryEntity)
      .findOne({
        where: { shareToken: trimmed, isShared: true, deletedAt: IsNull() },
      });
    if (!itinerary) throw new SharedItineraryNotFoundException();

    const stopovers = await this.dataSource
      .getRepository(StopoverEntity)
      .find({
        where: { itineraryId: itinerary.id, deletedAt: IsNull() },
        order: { arrivalTime: 'ASC', stopOrder: 'ASC' },
      });
    const stopoverIds = stopovers.map((stop) => stop.id);
    const activities =
      stopoverIds.length > 0
        ? await this.dataSource.getRepository(ActivityEntity).find({
            where: { stopoverId: In(stopoverIds), deletedAt: IsNull() },
            order: { startTime: 'ASC', activityOrder: 'ASC' },
          })
        : [];

    return {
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
      isAiGenerated: itinerary.isAiGenerated,
      routingSummary: itinerary.routingSummary ?? null,
      sharedAt: (itinerary.sharedAt ?? itinerary.updatedAt).toISOString(),
      stopovers: stopovers.map((stop) => ({
        id: stop.id,
        placeId: stop.placeId,
        customName: stop.customName,
        customAddress: stop.customAddress,
        latitude: stop.latitude,
        longitude: stop.longitude,
        stopOrder: stop.stopOrder,
        arrivalTime: stop.arrivalTime.toISOString(),
        departureTime: stop.departureTime.toISOString(),
        description: stop.description,
      })),
      activities: activities.map((act) => ({
        id: act.id,
        stopoverId: act.stopoverId,
        activityOrder: act.activityOrder,
        name: act.name,
        description: act.description,
        startTime: act.startTime.toISOString(),
        endTime: act.endTime.toISOString(),
        estimatedCost: act.estimatedCost,
        currency: act.currency,
      })),
    };
  }

  async cloneShared(
    shareToken: string,
    targetUserId: string,
    input: DuplicateItineraryRequest = {},
  ): Promise<ItineraryPlanResponse> {
    const trimmed = shareToken.trim();
    if (!trimmed) throw new SharedItineraryNotFoundException();
    await this.usersService.findById(targetUserId);

    return this.dataSource.transaction(async (manager) => {
      const source = await manager.getRepository(ItineraryEntity).findOne({
        where: { shareToken: trimmed, isShared: true, deletedAt: IsNull() },
      });
      if (!source) throw new SharedItineraryNotFoundException();
      return this.cloneItineraryRecord(manager, source, targetUserId, input);
    });
  }

  private async cloneItineraryRecord(
    manager: DataSource['manager'],
    source: ItineraryEntity,
    targetUserId: string,
    input: DuplicateItineraryRequest,
  ): Promise<ItineraryPlanResponse> {
    const itineraryRepo = manager.getRepository(ItineraryEntity);
    const stopoverRepo = manager.getRepository(StopoverEntity);
    const activityRepo = manager.getRepository(ActivityEntity);

    const deltaDays = input.startDate
      ? diffDays(source.startDate, input.startDate)
      : 0;
    const deltaMs = deltaDays * MS_PER_DAY;
    const nextStartDate = input.startDate ?? source.startDate;
    const nextEndDate = shiftDateString(source.endDate, deltaDays);
    const nextName =
      input.name?.trim() || `${source.name} (Bản sao)`.slice(0, 200);

    const sourceStopovers = await stopoverRepo.find({
      where: { itineraryId: source.id, deletedAt: IsNull() },
      order: { stopOrder: 'ASC', arrivalTime: 'ASC' },
    });
    const sourceStopoverIds = sourceStopovers.map((stop) => stop.id);
    const sourceActivities =
      sourceStopoverIds.length > 0
        ? await activityRepo.find({
            where: { stopoverId: In(sourceStopoverIds), deletedAt: IsNull() },
            order: { activityOrder: 'ASC', startTime: 'ASC' },
          })
        : [];

    // Keep place references only for places that are still active so cloning legacy trips stays reliable.
    const placeIds = [
      ...new Set(
        sourceStopovers
          .map((stop) => stop.placeId)
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const activePlaces =
      placeIds.length > 0
        ? await manager.getRepository(PlaceEntity).find({
            where: {
              id: In(placeIds),
              status: PlaceStatus.ACTIVE,
              deletedAt: IsNull(),
            },
            select: { id: true, name: true, address: true },
          })
        : [];
    const activePlaceMap = new Map(activePlaces.map((p) => [p.id, p]));

    const clonedItinerary = await itineraryRepo.save(
      itineraryRepo.create({
        touristUserId: targetUserId,
        name: nextName,
        destinationCity: source.destinationCity,
        description: source.description,
        startDate: nextStartDate,
        endDate: nextEndDate,
        timezone: source.timezone,
        adultCount: source.adultCount,
        childCount: source.childCount,
        budget: source.budget,
        currency: source.currency,
        status: ItineraryStatus.SAVED,
        isAiGenerated: source.isAiGenerated,
        // Drop cached routing summary when shifting dates so day keys stay consistent.
        routingSummary: deltaDays === 0 ? source.routingSummary : null,
        shareToken: null,
        isShared: false,
        sharedAt: null,
      }),
    );

    const clonedStopovers: StopoverEntity[] = [];
    const stopoverIdMap = new Map<string, string>();
    for (const stop of sourceStopovers) {
      const activePlace = stop.placeId ? activePlaceMap.get(stop.placeId) : null;
      const saved = await stopoverRepo.save(
        stopoverRepo.create({
          itineraryId: clonedItinerary.id,
          placeId: activePlace ? stop.placeId : null,
          customName: activePlace
            ? stop.customName
            : stop.customName || 'Địa điểm đã lưu',
          customAddress: stop.customAddress,
          latitude: stop.latitude,
          longitude: stop.longitude,
          stopOrder: stop.stopOrder,
          arrivalTime: shiftTimestamp(stop.arrivalTime, deltaMs),
          departureTime: shiftTimestamp(stop.departureTime, deltaMs),
          description: stop.description,
        }),
      );
      stopoverIdMap.set(stop.id, saved.id);
      clonedStopovers.push(saved);
    }

    const clonedActivities: ActivityEntity[] = [];
    for (const act of sourceActivities) {
      const nextStopoverId = stopoverIdMap.get(act.stopoverId);
      if (!nextStopoverId) continue;
      const saved = await activityRepo.save(
        activityRepo.create({
          stopoverId: nextStopoverId,
          activityOrder: act.activityOrder,
          name: act.name,
          description: act.description,
          startTime: shiftTimestamp(act.startTime, deltaMs),
          endTime: shiftTimestamp(act.endTime, deltaMs),
          estimatedCost: act.estimatedCost,
          currency: act.currency,
        }),
      );
      clonedActivities.push(saved);
    }

    return {
      itinerary: ItineraryMapper.toResponse(clonedItinerary),
      stopovers: clonedStopovers.map((item) => StopoverMapper.toResponse(item)),
      activities: clonedActivities.map((item) =>
        ActivityMapper.toResponse(item),
      ),
    };
  }
}
