import { ItineraryEntity, ItineraryStatus } from '../entities/itinerary.entity';
import {
  ItineraryNotFoundException,
  SharedItineraryNotFoundException,
} from '../exceptions/itinerary.exceptions';
import { StopoverEntity } from '../../stopovers/entities/stopover.entity';
import { ActivityEntity } from '../../activities/entities/activity.entity';
import { PlaceEntity } from '../../places/entities/place.entity';
import { ItinerarySharingService } from './itinerary-sharing.service';

function makeItinerary(overrides: Partial<ItineraryEntity> = {}): ItineraryEntity {
  const now = new Date('2026-12-01T00:00:00.000Z');
  return Object.assign(new ItineraryEntity(), {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    touristUserId: '11111111-1111-4111-8111-111111111111',
    name: 'Đà Nẵng 2 ngày',
    destinationCity: 'Đà Nẵng',
    description: 'Chuyến đi cuối tuần',
    startDate: '2026-12-20',
    endDate: '2026-12-21',
    timezone: 'Asia/Ho_Chi_Minh',
    adultCount: 2,
    childCount: 0,
    budget: 3000000,
    currency: 'VND',
    status: ItineraryStatus.SAVED,
    isAiGenerated: false,
    routingSummary: {
      version: 1,
      defaultProfile: 'driving',
      calculatedAt: now.toISOString(),
      totalDistanceKm: 10,
      totalTravelMinutes: 25,
      days: [],
    },
    shareToken: null,
    isShared: false,
    sharedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  });
}

describe('ItinerarySharingService', () => {
  const buildRepos = () => {
    const itineraryRepo = {
      findOne: jest.fn(),
      create: jest.fn((data: Partial<ItineraryEntity>) =>
        makeItinerary({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', ...data }),
      ),
      save: jest.fn(async (entity: ItineraryEntity) => entity),
    };
    const stopoverRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((data: Partial<StopoverEntity>) =>
        Object.assign(new StopoverEntity(), {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          ...data,
        }),
      ),
      save: jest.fn(async (entity: StopoverEntity) => entity),
    };
    const activityRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((data: Partial<ActivityEntity>) =>
        Object.assign(new ActivityEntity(), {
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          ...data,
        }),
      ),
      save: jest.fn(async (entity: ActivityEntity) => entity),
    };
    const placeRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    const getRepository = jest.fn((entity: unknown) => {
      if (entity === ItineraryEntity) return itineraryRepo;
      if (entity === StopoverEntity) return stopoverRepo;
      if (entity === ActivityEntity) return activityRepo;
      if (entity === PlaceEntity) return placeRepo;
      throw new Error('Unexpected entity');
    });
    const dataSource = {
      getRepository,
      transaction: jest.fn(
        async (fn: (manager: { getRepository: typeof getRepository }) => unknown) =>
          fn({ getRepository }),
      ),
    };
    const usersService = { findById: jest.fn().mockResolvedValue({}) };
    return {
      itineraryRepo,
      stopoverRepo,
      activityRepo,
      placeRepo,
      dataSource,
      usersService,
    };
  };

  it('enables share, reuses token, regenerates when requested, and revokes token on disable', async () => {
    const ctx = buildRepos();
    const record = makeItinerary();
    ctx.itineraryRepo.findOne.mockResolvedValue(record);
    const service = new ItinerarySharingService(
      ctx.dataSource as never,
      ctx.usersService as never,
    );

    const first = await service.enableShare(record.id, record.touristUserId);
    expect(first.isShared).toBe(true);
    expect(first.shareToken).toBeTruthy();
    expect(first.shareUrl).toBe(`/shared/itineraries/${first.shareToken}`);

    const second = await service.enableShare(record.id, record.touristUserId);
    expect(second.shareToken).toBe(first.shareToken);

    const regenerated = await service.enableShare(
      record.id,
      record.touristUserId,
      true,
    );
    expect(regenerated.shareToken).not.toBe(first.shareToken);

    await service.disableShare(record.id, record.touristUserId);
    expect(record.isShared).toBe(false);
    expect(record.shareToken).toBeNull();
    expect(record.sharedAt).toBeNull();
  });

  it('throws SharedItineraryNotFoundException for missing/revoked tokens and strips owner fields', async () => {
    const ctx = buildRepos();
    const service = new ItinerarySharingService(
      ctx.dataSource as never,
      ctx.usersService as never,
    );

    ctx.itineraryRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.getSharedByToken('missing')).rejects.toThrow(
      SharedItineraryNotFoundException,
    );

    const shared = makeItinerary({
      isShared: true,
      shareToken: 'tok_123',
      sharedAt: new Date('2026-12-02T00:00:00.000Z'),
    });
    ctx.itineraryRepo.findOne.mockResolvedValueOnce(shared);
    const payload = await service.getSharedByToken('tok_123');

    expect(payload.name).toBe('Đà Nẵng 2 ngày');
    expect('touristUserId' in payload).toBe(false);
    expect('shareToken' in payload).toBe(false);
  });

  it('duplicates an itinerary, shifts stopover/activity dates, resets share state and routing summary', async () => {
    const ctx = buildRepos();
    const source = makeItinerary({
      isShared: true,
      shareToken: 'tok_abc',
      sharedAt: new Date(),
    });
    ctx.itineraryRepo.findOne.mockResolvedValue(source);
    ctx.stopoverRepo.find.mockResolvedValue([
      Object.assign(new StopoverEntity(), {
        id: 'stop-1',
        itineraryId: source.id,
        placeId: 'place-active',
        customName: 'Cầu Rồng',
        customAddress: 'Đà Nẵng',
        latitude: 16.061,
        longitude: 108.227,
        stopOrder: 1,
        arrivalTime: new Date('2026-12-20T02:00:00.000Z'),
        departureTime: new Date('2026-12-20T04:00:00.000Z'),
        description: null,
      }),
    ]);
    ctx.activityRepo.find.mockResolvedValue([
      Object.assign(new ActivityEntity(), {
        id: 'act-1',
        stopoverId: 'stop-1',
        activityOrder: 1,
        name: 'Chụp ảnh',
        description: null,
        startTime: new Date('2026-12-20T02:15:00.000Z'),
        endTime: new Date('2026-12-20T03:00:00.000Z'),
        estimatedCost: null,
        currency: 'VND',
      }),
    ]);
    ctx.placeRepo.find.mockResolvedValue([
      Object.assign(new PlaceEntity(), {
        id: 'place-active',
        name: 'Cầu Rồng',
        address: 'Đà Nẵng',
      }),
    ]);

    const service = new ItinerarySharingService(
      ctx.dataSource as never,
      ctx.usersService as never,
    );
    const result = await service.duplicate(source.id, source.touristUserId, {
      name: 'Bản mới',
      startDate: '2026-12-25',
    });

    expect(result.itinerary.name).toBe('Bản mới');
    expect(result.itinerary.startDate).toBe('2026-12-25');
    expect(result.itinerary.endDate).toBe('2026-12-26');
    expect(result.itinerary.isShared).toBe(false);
    expect(result.itinerary.shareToken).toBeNull();
    expect(result.itinerary.routingSummary).toBeNull();
    expect(result.stopovers[0]?.arrivalTime).toBe('2026-12-25T02:00:00.000Z');
    expect(result.activities[0]?.startTime).toBe('2026-12-25T02:15:00.000Z');

    ctx.itineraryRepo.findOne.mockResolvedValueOnce(
      makeItinerary({ touristUserId: 'other-user' }),
    );
    await expect(
      service.duplicate(source.id, source.touristUserId),
    ).rejects.toThrow(ItineraryNotFoundException);
  });
});
