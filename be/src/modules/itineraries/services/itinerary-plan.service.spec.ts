import { ConflictException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { ActivityEntity } from '../../activities/entities/activity.entity';
import { PlaceEntity } from '../../places/entities/place.entity';
import { StopoverEntity } from '../../stopovers/entities/stopover.entity';
import type { UsersService } from '../../users/services/users.service';
import type { SaveItineraryPlanRequest } from '../dtos/requests/save-itinerary-plan.request';
import { ItineraryEntity, ItineraryStatus } from '../entities/itinerary.entity';
import { ItineraryPlanService } from './itinerary-plan.service';

interface InsertCall {
  entity: unknown;
  values: Array<Record<string, unknown>>;
  returning: string[];
}

describe('ItineraryPlanService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const itineraryId = '22222222-2222-4222-8222-222222222222';
  const placeId = '33333333-3333-4333-8333-333333333333';

  const makeBasePlan = (
    overrides: Partial<SaveItineraryPlanRequest> = {},
  ): SaveItineraryPlanRequest => ({
    name: ' Da Nang Trip ',
    destinationCity: ' Da Nang ',
    description: ' Test plan ',
    startDate: '2026-12-01',
    endDate: '2026-12-10',
    timezone: 'Asia/Ho_Chi_Minh',
    adultCount: 2,
    childCount: 0,
    budget: 5000000,
    currency: 'vnd',
    status: ItineraryStatus.SAVED,
    isAiGenerated: false,
    stopovers: [],
    ...overrides,
  });

  const makeHarness = () => {
    const insertCalls: InsertCall[] = [];
    const updateCalls: Array<{
      entity: unknown;
      set: Record<string, unknown>;
      where: Record<string, unknown>;
      returning: string[];
    }> = [];

    const now = new Date('2026-12-01T00:00:00.000Z');
    const updatedFromDb = new Date('2026-12-01T01:00:00.000Z');

    let stopoverSeq = 0;
    let activitySeq = 0;

    const createInsertQueryBuilder = () => {
      let targetEntity: unknown;
      let values: Array<Record<string, unknown>> = [];
      let returning: string[] = [];

      const qb = {
        insert: () => qb,
        into: (entity: unknown) => {
          targetEntity = entity;
          return qb;
        },
        values: (rows: Array<Record<string, unknown>>) => {
          values = rows;
          return qb;
        },
        returning: (cols: string[]) => {
          returning = cols;
          return qb;
        },
        execute: async () => {
          insertCalls.push({ entity: targetEntity, values, returning });
          if (targetEntity === StopoverEntity) {
            // Return in reversed order to verify stopOrder-based mapping and sorting.
            const rows = values.map((row) => {
              stopoverSeq += 1;
              return {
                id: `stop-${stopoverSeq}`,
                itinerary_id: row.itineraryId,
                place_id: row.placeId,
                custom_name: row.customName,
                custom_address: row.customAddress,
                latitude:
                  row.latitude === null ? null : String(row.latitude as number),
                longitude:
                  row.longitude === null
                    ? null
                    : String(row.longitude as number),
                stop_order: row.stopOrder,
                arrival_time: (row.arrivalTime as Date).toISOString(),
                departure_time: (row.departureTime as Date).toISOString(),
                description: row.description,
                created_at: now.toISOString(),
                updated_at: now.toISOString(),
                deleted_at: null,
              };
            });
            return { raw: rows.reverse() };
          }
          if (targetEntity === ActivityEntity) {
            const rows = values.map((row) => {
              activitySeq += 1;
              return {
                id: `act-${activitySeq}`,
                stopover_id: row.stopoverId,
                activity_order: row.activityOrder,
                name: row.name,
                description: row.description,
                start_time: (row.startTime as Date).toISOString(),
                end_time: (row.endTime as Date).toISOString(),
                estimated_cost:
                  row.estimatedCost === null
                    ? null
                    : `${Number(row.estimatedCost).toFixed(2)}`,
                currency: row.currency,
                created_at: now.toISOString(),
                updated_at: now.toISOString(),
                deleted_at: null,
              };
            });
            return { raw: rows.reverse() };
          }
          return { raw: [] };
        },
      };
      return qb;
    };

    const createUpdateQueryBuilder = () => {
      let targetEntity: unknown;
      let setValues: Record<string, unknown> = {};
      let whereParams: Record<string, unknown> = {};
      let returning: string[] = [];

      const qb = {
        update: (entity: unknown) => {
          targetEntity = entity;
          return qb;
        },
        set: (values: Record<string, unknown>) => {
          setValues = values;
          return qb;
        },
        where: (_clause: string, params: Record<string, unknown>) => {
          whereParams = params;
          return qb;
        },
        returning: (cols: string[]) => {
          returning = cols;
          return qb;
        },
        execute: async () => {
          updateCalls.push({
            entity: targetEntity,
            set: setValues,
            where: whereParams,
            returning,
          });
          return { raw: [{ updated_at: updatedFromDb.toISOString() }] };
        },
      };
      return qb;
    };

    const itineraryRepo = {
      create: jest.fn((data: Partial<ItineraryEntity>) => ({
        ...data,
      })),
      save: jest.fn(async (entity: Partial<ItineraryEntity>) => ({
        id: itineraryId,
        ...entity,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => createUpdateQueryBuilder()),
    };

    const stopoverRepo = {
      create: jest.fn(),
      save: jest.fn(),
      find: jest.fn(async () => []),
      update: jest.fn(async () => ({})),
      createQueryBuilder: jest.fn(() => createInsertQueryBuilder()),
    };

    const activityRepo = {
      create: jest.fn(),
      save: jest.fn(),
      update: jest.fn(async () => ({})),
      createQueryBuilder: jest.fn(() => createInsertQueryBuilder()),
    };

    const placeRepo = {
      find: jest.fn(async () => [{ id: placeId }]),
    };

    const manager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === ItineraryEntity) return itineraryRepo;
        if (entity === StopoverEntity) return stopoverRepo;
        if (entity === ActivityEntity) return activityRepo;
        if (entity === PlaceEntity) return placeRepo;
        throw new Error(`Unexpected repository entity: ${String(entity)}`);
      }),
    };

    const dataSource = {
      transaction: jest.fn(
        async (cb: (m: typeof manager) => Promise<unknown>) => cb(manager),
      ),
    };

    const usersService = {
      findById: jest.fn(async () => ({ id: userId })),
    };

    const service = new ItineraryPlanService(
      dataSource as unknown as DataSource,
      usersService as unknown as UsersService,
    );

    return {
      service,
      itineraryRepo,
      stopoverRepo,
      activityRepo,
      placeRepo,
      usersService,
      insertCalls,
      updateCalls,
      now,
      updatedFromDb,
    };
  };

  it('batch inserts stopovers and activities in single queries and maps returning rows safely', async () => {
    const h = makeHarness();

    const result = await h.service.createPlan(
      userId,
      makeBasePlan({
        stopovers: [
          {
            placeId,
            stopOrder: 1,
            arrivalTime: '2026-12-01T01:00:00.000Z',
            departureTime: '2026-12-01T04:00:00.000Z',
            activities: [
              {
                activityOrder: 1,
                name: 'Coffee',
                startTime: '2026-12-01T01:15:00.000Z',
                endTime: '2026-12-01T02:00:00.000Z',
                estimatedCost: 120000,
                currency: 'vnd',
              },
              {
                activityOrder: 2,
                name: 'Walk',
                startTime: '2026-12-01T02:30:00.000Z',
                endTime: '2026-12-01T03:30:00.000Z',
                estimatedCost: null,
                currency: 'VND',
              },
            ],
          },
          {
            customName: 'Beach',
            customAddress: 'My Khe',
            latitude: 16.0598,
            longitude: 108.2471,
            stopOrder: 2,
            arrivalTime: '2026-12-01T06:00:00.000Z',
            departureTime: '2026-12-01T09:00:00.000Z',
            activities: [
              {
                activityOrder: 1,
                name: 'Swim',
                startTime: '2026-12-01T06:30:00.000Z',
                endTime: '2026-12-01T08:00:00.000Z',
                estimatedCost: 50000.5,
                currency: 'VND',
              },
            ],
          },
        ],
      }),
    );

    expect(h.stopoverRepo.save).not.toHaveBeenCalled();
    expect(h.activityRepo.save).not.toHaveBeenCalled();

    const stopoverInserts = h.insertCalls.filter(
      (c) => c.entity === StopoverEntity,
    );
    const activityInserts = h.insertCalls.filter(
      (c) => c.entity === ActivityEntity,
    );
    expect(stopoverInserts).toHaveLength(1);
    expect(stopoverInserts[0].values).toHaveLength(2);
    expect(stopoverInserts[0].returning).toContain('stopOrder');
    expect(stopoverInserts[0].returning).toContain('itineraryId');
    expect(activityInserts).toHaveLength(1);
    expect(activityInserts[0].values).toHaveLength(3);
    expect(activityInserts[0].returning).toContain('stopoverId');
    expect(activityInserts[0].returning).toContain('estimatedCost');

    // Check stopOrder-based foreign key linking despite reversed RETURNING rows.
    const stop1Id = result.stopovers[0].id;
    const stop2Id = result.stopovers[1].id;
    expect(result.stopovers.map((s) => s.stopOrder)).toEqual([1, 2]);
    expect(result.stopovers[1].latitude).toBe(16.0598);
    expect(result.stopovers[1].longitude).toBe(108.2471);

    expect(result.activities.map((a) => a.name)).toEqual([
      'Coffee',
      'Walk',
      'Swim',
    ]);
    expect(result.activities[0].stopoverId).toBe(stop1Id);
    expect(result.activities[0].estimatedCost).toBe(120000);
    expect(result.activities[1].stopoverId).toBe(stop1Id);
    expect(result.activities[1].estimatedCost).toBeNull();
    expect(result.activities[2].stopoverId).toBe(stop2Id);
    expect(result.activities[2].estimatedCost).toBe(50000.5);
  });

  it('skips stopover and activity inserts when plan has no stopovers', async () => {
    const h = makeHarness();

    const result = await h.service.createPlan(userId, makeBasePlan());

    expect(h.insertCalls).toHaveLength(0);
    expect(result.stopovers).toEqual([]);
    expect(result.activities).toEqual([]);
  });

  it('chunks large activity batches at 500 rows per query', async () => {
    const h = makeHarness();
    const stopovers: SaveItineraryPlanRequest['stopovers'] = [];
    // 52 stopovers across 6 days (<= 10/day) x 10 activities = 520 activities.
    for (let s = 0; s < 52; s += 1) {
      const day = Math.floor(s / 10) + 1;
      const slot = s % 10;
      const dayStr = String(day).padStart(2, '0');
      const startHour = slot * 2;
      const activities = Array.from({ length: 10 }, (_, a) => {
        const actStartMin = a * 10;
        const start = new Date(
          Date.UTC(2026, 11, day, startHour, actStartMin, 0),
        );
        const end = new Date(start.getTime() + 5 * 60_000);
        return {
          activityOrder: a + 1,
          name: `Act ${s + 1}-${a + 1}`,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          estimatedCost: 1000,
          currency: 'VND',
        };
      });

      const arrival = new Date(Date.UTC(2026, 11, day, startHour, 0, 0));
      const departure = new Date(Date.UTC(2026, 11, day, startHour + 1, 50, 0));
      stopovers.push({
        customName: `Stop ${s + 1} (${dayStr})`,
        customAddress: 'Addr',
        latitude: 16.05,
        longitude: 108.2,
        stopOrder: s + 1,
        arrivalTime: arrival.toISOString(),
        departureTime: departure.toISOString(),
        activities,
      });
    }

    const result = await h.service.createPlan(
      userId,
      makeBasePlan({ timezone: 'UTC', stopovers }),
    );

    const stopoverInserts = h.insertCalls.filter(
      (c) => c.entity === StopoverEntity,
    );
    const activityInserts = h.insertCalls.filter(
      (c) => c.entity === ActivityEntity,
    );
    expect(stopoverInserts).toHaveLength(1);
    expect(stopoverInserts[0].values).toHaveLength(52);
    expect(activityInserts).toHaveLength(2);
    expect(activityInserts[0].values).toHaveLength(500);
    expect(activityInserts[1].values).toHaveLength(20);
    expect(result.stopovers).toHaveLength(52);
    expect(result.activities).toHaveLength(520);
  });

  it('replacePlan selects only stopover ids, updates itinerary without repo.save, and batch inserts new rows', async () => {
    const h = makeHarness();
    h.itineraryRepo.findOne.mockResolvedValue({
      id: itineraryId,
      touristUserId: userId,
      name: 'Old',
      destinationCity: 'Da Nang',
      description: null,
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      timezone: 'Asia/Ho_Chi_Minh',
      adultCount: 2,
      childCount: 0,
      budget: null,
      currency: 'VND',
      status: ItineraryStatus.SAVED,
      isAiGenerated: false,
      routingSummary: null,
      createdAt: h.now,
      updatedAt: h.now,
      deletedAt: null,
    });
    h.stopoverRepo.find.mockResolvedValue([{ id: 'old-stop-1' }] as never);

    const result = await h.service.replacePlan(
      itineraryId,
      userId,
      makeBasePlan({
        expectedUpdatedAt: h.now.toISOString(),
        stopovers: [
          {
            placeId,
            stopOrder: 1,
            arrivalTime: '2026-12-01T01:00:00.000Z',
            departureTime: '2026-12-01T03:00:00.000Z',
            activities: [],
          },
        ],
      }),
    );

    expect(h.stopoverRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({ select: { id: true } }),
    );
    expect(h.activityRepo.update).toHaveBeenCalledTimes(1);
    expect(h.stopoverRepo.update).toHaveBeenCalledTimes(1);
    expect(h.itineraryRepo.save).not.toHaveBeenCalled();
    expect(h.updateCalls).toHaveLength(1);
    expect(h.updateCalls[0].entity).toBe(ItineraryEntity);
    expect(h.updateCalls[0].returning).toEqual(['updatedAt']);
    expect(h.insertCalls).toHaveLength(1);
    expect(h.insertCalls[0].entity).toBe(StopoverEntity);
    expect(result.itinerary.updatedAt).toBe(h.updatedFromDb.toISOString());
    expect(result.stopovers).toHaveLength(1);
    expect(result.activities).toEqual([]);
  });

  it('replacePlan throws ConflictException when expectedUpdatedAt is stale', async () => {
    const h = makeHarness();
    h.itineraryRepo.findOne.mockResolvedValue({
      id: itineraryId,
      touristUserId: userId,
      updatedAt: h.updatedFromDb,
    });

    await expect(
      h.service.replacePlan(
        itineraryId,
        userId,
        makeBasePlan({ expectedUpdatedAt: h.now.toISOString() }),
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(h.stopoverRepo.find).not.toHaveBeenCalled();
    expect(h.updateCalls).toHaveLength(0);
    expect(h.insertCalls).toHaveLength(0);
  });
});
