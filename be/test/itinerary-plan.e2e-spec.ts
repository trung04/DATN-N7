import type { INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter';
import { configureHttpApplication } from '../src/common/http/configure-http-application';
import { ActivityEntity } from '../src/modules/activities/entities/activity.entity';
import { InvalidSessionException } from '../src/modules/auth/exceptions/auth.exceptions';
import { AccessSessionGuard } from '../src/modules/auth/guards/access-session.guard';
import { AuthService } from '../src/modules/auth/services/auth.service';
import { RolesGuard } from '../src/modules/authorization/guards/roles.guard';
import { ItinerariesController } from '../src/modules/itineraries/controllers/itineraries.controller';
import { ItineraryEntity } from '../src/modules/itineraries/entities/itinerary.entity';
import { ItinerariesService } from '../src/modules/itineraries/services/itineraries.service';
import { ItineraryPlanService } from '../src/modules/itineraries/services/itinerary-plan.service';
import { PlaceEntity } from '../src/modules/places/entities/place.entity';
import { StopoverEntity } from '../src/modules/stopovers/entities/stopover.entity';
import { UserRole } from '../src/modules/users/entities/user.entity';
import { UsersService } from '../src/modules/users/services/users.service';

const userId = '10000000-0000-4000-8000-000000000001';
const otherUserId = '10000000-0000-4000-8000-000000000099';
const activePlaceId = '30000000-0000-4000-8000-000000000002';
const inactivePlaceId = '30000000-0000-4000-8000-000000000009';
const cookie = 'login_access=plan-tourist-fixture';

describe('Transactional itinerary plan endpoints', () => {
  let app: INestApplication;
  let seq = 1;
  let itineraries = new Map<string, ItineraryEntity>();
  let stopovers = new Map<string, StopoverEntity>();
  let activities = new Map<string, ActivityEntity>();

  const nextUuid = () =>
    `50000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  function createTransactionalDataSource() {
    return {
      transaction: async <T>(
        fn: (manager: { getRepository: (entity: unknown) => unknown }) => Promise<T>,
      ): Promise<T> => {
        // Snapshot for rollback on error
        const snapItin = new Map(
          [...itineraries.entries()].map(([k, v]) => [k, { ...v }]),
        );
        const snapStop = new Map(
          [...stopovers.entries()].map(([k, v]) => [k, { ...v }]),
        );
        const snapAct = new Map(
          [...activities.entries()].map(([k, v]) => [k, { ...v }]),
        );

        const manager = {
          getRepository: (entity: unknown) => {
            if (entity === PlaceEntity) {
              return {
                find: async ({ where }: { where: { id: { value: string[] } } }) => {
                  const ids: string[] = where.id?.value ?? [];
                  return ids
                    .filter((id) => id === activePlaceId)
                    .map((id) => ({ id }));
                },
              };
            }
            if (entity === ItineraryEntity) {
              return {
                create: (data: Partial<ItineraryEntity>) => ({
                  ...data,
                }),
                save: async (item: Partial<ItineraryEntity>) => {
                  const now = new Date();
                  const saved: ItineraryEntity = {
                    ...(item as ItineraryEntity),
                    id: item.id ?? nextUuid(),
                    createdAt: item.createdAt ?? now,
                    updatedAt: item.updatedAt ?? now,
                    deletedAt: item.deletedAt ?? null,
                  };
                  itineraries.set(saved.id, saved);
                  return saved;
                },
                findOne: async ({ where }: { where: { id: string } }) => {
                  const found = itineraries.get(where.id);
                  return found && !found.deletedAt ? { ...found } : null;
                },
                createQueryBuilder: () => {
                  let patch: Partial<ItineraryEntity> = {};
                  let targetId = '';
                  const qb = {
                    update: () => qb,
                    set: (values: Partial<ItineraryEntity>) => {
                      patch = values;
                      return qb;
                    },
                    where: (_clause: string, params: { id: string }) => {
                      targetId = params.id;
                      return qb;
                    },
                    returning: () => qb,
                    execute: async () => {
                      const existing = itineraries.get(targetId);
                      const updatedAt = patch.updatedAt ?? new Date();
                      if (existing) {
                        itineraries.set(targetId, {
                          ...existing,
                          ...patch,
                          updatedAt,
                        });
                      }
                      return { raw: [{ updated_at: updatedAt.toISOString() }] };
                    },
                  };
                  return qb;
                },
              };
            }
            if (entity === StopoverEntity) {
              return {
                create: (data: Partial<StopoverEntity>) => ({ ...data }),
                save: async (item: Partial<StopoverEntity>) => {
                  const now = new Date();
                  const saved: StopoverEntity = {
                    ...(item as StopoverEntity),
                    id: item.id ?? nextUuid(),
                    createdAt: item.createdAt ?? now,
                    updatedAt: item.updatedAt ?? now,
                    deletedAt: item.deletedAt ?? null,
                  };
                  stopovers.set(saved.id, saved);
                  return saved;
                },
                createQueryBuilder: () => {
                  let rows: Array<Partial<StopoverEntity>> = [];
                  const qb = {
                    insert: () => qb,
                    into: () => qb,
                    values: (items: Array<Partial<StopoverEntity>>) => {
                      rows = items;
                      return qb;
                    },
                    returning: () => qb,
                    execute: async () => {
                      const now = new Date();
                      const raw = rows.map((item) => {
                        const saved: StopoverEntity = {
                          ...(item as StopoverEntity),
                          id: item.id ?? nextUuid(),
                          createdAt: item.createdAt ?? now,
                          updatedAt: item.updatedAt ?? now,
                          deletedAt: item.deletedAt ?? null,
                        };
                        stopovers.set(saved.id, saved);
                        return {
                          id: saved.id,
                          itinerary_id: saved.itineraryId,
                          place_id: saved.placeId,
                          custom_name: saved.customName,
                          custom_address: saved.customAddress,
                          latitude: saved.latitude,
                          longitude: saved.longitude,
                          stop_order: saved.stopOrder,
                          arrival_time: saved.arrivalTime.toISOString(),
                          departure_time: saved.departureTime.toISOString(),
                          description: saved.description,
                          created_at: saved.createdAt.toISOString(),
                          updated_at: saved.updatedAt.toISOString(),
                          deleted_at: null,
                        };
                      });
                      return { raw };
                    },
                  };
                  return qb;
                },
                find: async ({ where }: { where: { itineraryId: string } }) =>
                  [...stopovers.values()].filter(
                    (s) => s.itineraryId === where.itineraryId && !s.deletedAt,
                  ),
                update: async (
                  where: { id: { value: string[] } },
                  patch: Partial<StopoverEntity>,
                ) => {
                  const ids = new Set(where.id?.value ?? []);
                  for (const [id, row] of stopovers.entries()) {
                    if (ids.has(id) && !row.deletedAt) {
                      stopovers.set(id, { ...row, ...patch });
                    }
                  }
                },
              };
            }
            if (entity === ActivityEntity) {
              return {
                create: (data: Partial<ActivityEntity>) => ({ ...data }),
                save: async (item: Partial<ActivityEntity>) => {
                  const now = new Date();
                  const saved: ActivityEntity = {
                    ...(item as ActivityEntity),
                    id: item.id ?? nextUuid(),
                    createdAt: item.createdAt ?? now,
                    updatedAt: item.updatedAt ?? now,
                    deletedAt: item.deletedAt ?? null,
                  };
                  activities.set(saved.id, saved);
                  return saved;
                },
                createQueryBuilder: () => {
                  let rows: Array<Partial<ActivityEntity>> = [];
                  const qb = {
                    insert: () => qb,
                    into: () => qb,
                    values: (items: Array<Partial<ActivityEntity>>) => {
                      rows = items;
                      return qb;
                    },
                    returning: () => qb,
                    execute: async () => {
                      const now = new Date();
                      const raw = rows.map((item) => {
                        const saved: ActivityEntity = {
                          ...(item as ActivityEntity),
                          id: item.id ?? nextUuid(),
                          createdAt: item.createdAt ?? now,
                          updatedAt: item.updatedAt ?? now,
                          deletedAt: item.deletedAt ?? null,
                        };
                        activities.set(saved.id, saved);
                        return {
                          id: saved.id,
                          stopover_id: saved.stopoverId,
                          activity_order: saved.activityOrder,
                          name: saved.name,
                          description: saved.description,
                          start_time: saved.startTime.toISOString(),
                          end_time: saved.endTime.toISOString(),
                          estimated_cost:
                            saved.estimatedCost === null
                              ? null
                              : saved.estimatedCost.toFixed(2),
                          currency: saved.currency,
                          created_at: saved.createdAt.toISOString(),
                          updated_at: saved.updatedAt.toISOString(),
                          deleted_at: null,
                        };
                      });
                      return { raw };
                    },
                  };
                  return qb;
                },
                update: async (
                  where: { stopoverId: { value: string[] } },
                  patch: Partial<ActivityEntity>,
                ) => {
                  const ids = new Set(where.stopoverId?.value ?? []);
                  for (const [id, row] of activities.entries()) {
                    if (ids.has(row.stopoverId) && !row.deletedAt) {
                      activities.set(id, { ...row, ...patch });
                    }
                  }
                },
              };
            }
            throw new Error('Unexpected entity');
          },
        };

        try {
          return await fn(manager);
        } catch (err) {
          itineraries = snapItin;
          stopovers = snapStop;
          activities = snapAct;
          throw err;
        }
      },
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ItinerariesController],
      providers: [
        ItineraryPlanService,
        { provide: ItinerariesService, useValue: {} },
        {
          provide: UsersService,
          useValue: { findById: jest.fn(async (id: string) => ({ id })) },
        },
        { provide: DataSource, useValue: createTransactionalDataSource() },
        {
          provide: AuthService,
          useValue: {
            authenticate: jest.fn(async (token: string) => {
              if (token === 'plan-tourist-fixture') {
                return { id: userId, role: UserRole.TOURIST };
              }
              if (token === 'other-tourist-fixture') {
                return { id: otherUserId, role: UserRole.TOURIST };
              }
              throw new InvalidSessionException();
            }),
          },
        },
        { provide: APP_GUARD, useClass: AccessSessionGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    configureHttpApplication(app);
    await app.init();
  });

  beforeEach(() => {
    seq = 1;
    itineraries.clear();
    stopovers.clear();
    activities.clear();
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates an itinerary with catalog + custom stopovers and activities in one transaction', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/itineraries/plan')
      .set('Cookie', cookie)
      .send({
        name: 'Khám phá Đà Nẵng',
        destinationCity: 'Đà Nẵng',
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        adultCount: 2,
        childCount: 0,
        budget: 5000000,
        isAiGenerated: true,
        stopovers: [
          {
            placeId: activePlaceId,
            stopOrder: 1,
            arrivalTime: '2026-12-10T09:00:00+07:00',
            departureTime: '2026-12-10T11:00:00+07:00',
            description: 'Tắm biển buổi sáng',
            activities: [
              {
                activityOrder: 1,
                name: 'Tắm biển',
                startTime: '2026-12-10T09:15:00+07:00',
                endTime: '2026-12-10T10:30:00+07:00',
                estimatedCost: 50000,
              },
            ],
          },
          {
            customName: 'Quán cà phê góc phố',
            customAddress: 'Sơn Trà, Đà Nẵng',
            latitude: 16.07,
            longitude: 108.24,
            stopOrder: 2,
            arrivalTime: '2026-12-10T14:00:00+07:00',
            departureTime: '2026-12-10T15:30:00+07:00',
            activities: [],
          },
        ],
      })
      .expect(201);

    expect(res.body.itinerary.name).toBe('Khám phá Đà Nẵng');
    expect(res.body.itinerary.isAiGenerated).toBe(true);
    expect(res.body.stopovers).toHaveLength(2);
    expect(res.body.stopovers[0].placeId).toBe(activePlaceId);
    expect(res.body.stopovers[1].customName).toBe('Quán cà phê góc phố');
    expect(res.body.activities).toHaveLength(1);
    expect(res.body.activities[0].estimatedCost).toBe(50000);
  });

  it('replaces an existing itinerary plan atomically and enforces expectedUpdatedAt optimistic concurrency', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/itineraries/plan')
      .set('Cookie', cookie)
      .send({
        name: 'Bản gốc',
        destinationCity: 'Đà Nẵng',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        adultCount: 2,
        childCount: 0,
        stopovers: [
          {
            placeId: activePlaceId,
            stopOrder: 1,
            arrivalTime: '2026-12-10T09:00:00+07:00',
            departureTime: '2026-12-10T11:00:00+07:00',
            activities: [],
          },
        ],
      })
      .expect(201);

    const itineraryId = created.body.itinerary.id;
    const staleTimestamp = '2020-01-01T00:00:00.000Z';

    await request(app.getHttpServer())
      .put(`/api/v1/itineraries/${itineraryId}/plan`)
      .set('Cookie', cookie)
      .send({
        name: 'Bản cũ bị conflict',
        destinationCity: 'Đà Nẵng',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        adultCount: 2,
        childCount: 0,
        expectedUpdatedAt: staleTimestamp,
        stopovers: [],
      })
      .expect(409);

    // Other tourist cannot replace someone else's itinerary
    await request(app.getHttpServer())
      .put(`/api/v1/itineraries/${itineraryId}/plan`)
      .set('Cookie', 'login_access=other-tourist-fixture')
      .send({
        name: 'Chiếm quyền',
        destinationCity: 'Đà Nẵng',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        adultCount: 2,
        childCount: 0,
        stopovers: [],
      })
      .expect(404);

    // Valid replacement succeeds and soft-deletes previous stopover
    const updated = await request(app.getHttpServer())
      .put(`/api/v1/itineraries/${itineraryId}/plan`)
      .set('Cookie', cookie)
      .send({
        name: 'Bản đã chỉnh sửa',
        destinationCity: 'Đà Nẵng',
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        adultCount: 3,
        childCount: 1,
        expectedUpdatedAt: created.body.itinerary.updatedAt,
        stopovers: [
          {
            customName: 'Điểm ngắm hoàng hôn mới',
            latitude: 16.1,
            longitude: 108.28,
            stopOrder: 1,
            arrivalTime: '2026-12-11T16:30:00+07:00',
            departureTime: '2026-12-11T18:00:00+07:00',
            activities: [],
          },
        ],
      })
      .expect(200);

    expect(updated.body.itinerary.name).toBe('Bản đã chỉnh sửa');
    expect(updated.body.stopovers).toHaveLength(1);
    expect(updated.body.stopovers[0].customName).toBe('Điểm ngắm hoàng hôn mới');
    const activeStops = [...stopovers.values()].filter((s) => !s.deletedAt);
    expect(activeStops).toHaveLength(1);
  });

  it('rejects inactive places and overlapping stopovers without persisting partial rows', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/itineraries/plan')
      .set('Cookie', cookie)
      .send({
        name: 'Lỗi địa điểm không tồn tại',
        destinationCity: 'Đà Nẵng',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        adultCount: 2,
        childCount: 0,
        stopovers: [
          {
            placeId: inactivePlaceId,
            stopOrder: 1,
            arrivalTime: '2026-12-10T09:00:00+07:00',
            departureTime: '2026-12-10T11:00:00+07:00',
            activities: [],
          },
        ],
      })
      .expect(400);

    expect(itineraries.size).toBe(0);
    expect(stopovers.size).toBe(0);

    await request(app.getHttpServer())
      .post('/api/v1/itineraries/plan')
      .set('Cookie', cookie)
      .send({
        name: 'Lỗi trùng giờ',
        destinationCity: 'Đà Nẵng',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        adultCount: 2,
        childCount: 0,
        stopovers: [
          {
            placeId: activePlaceId,
            stopOrder: 1,
            arrivalTime: '2026-12-10T09:00:00+07:00',
            departureTime: '2026-12-10T11:00:00+07:00',
            activities: [],
          },
          {
            customName: 'Điểm chồng giờ',
            latitude: 16.05,
            longitude: 108.2,
            stopOrder: 2,
            arrivalTime: '2026-12-10T10:30:00+07:00',
            departureTime: '2026-12-10T12:00:00+07:00',
            activities: [],
          },
        ],
      })
      .expect(409);

    expect(itineraries.size).toBe(0);
  });
});
