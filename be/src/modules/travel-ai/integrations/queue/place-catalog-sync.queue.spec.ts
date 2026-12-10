import { ConfigService } from '@nestjs/config';
import { PlaceStatus, PlaceSourceType } from '../../../places/entities/place.entity';
import { PlaceNotFoundException } from '../../../places/exceptions/place.exceptions';
import type { PlaceDetailsData } from '../../../places/interfaces/place.repository.interface';
import { PlacesService } from '../../../places/services/places.service';
import type { TravelAiIntegration } from '../../interfaces/travel-ai.integration';
import { PlaceCatalogSyncQueue } from './place-catalog-sync.queue';

function makeDetails(overrides: Partial<PlaceDetailsData['place']> = {}): PlaceDetailsData {
  return {
    place: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Bãi biển Mỹ Khê',
      description: 'Bãi biển đẹp tại Đà Nẵng',
      address: 'Võ Nguyên Giáp, Đà Nẵng',
      city: 'Đà Nẵng',
      countryCode: 'VN',
      provinceCode: '48',
      timezone: 'Asia/Ho_Chi_Minh',
      latitude: 16.059,
      longitude: 108.245,
      status: PlaceStatus.ACTIVE,
      averageRating: 4.7,
      reviewCount: 120,
      openingHours: { display: '05:00 - 22:00' },
      estimatedVisitDurationMinutes: 90,
      amenities: ['Bãi đậu xe'],
      bestVisitTimes: ['Buổi sáng'],
      suitableFor: ['Gia đình'],
      contactPhone: null,
      contactWebsite: null,
      sourceType: PlaceSourceType.MANUAL,
      sourceProvider: null,
      externalProviderId: null,
      sourceUrl: null,
      attributionText: null,
      licenseCode: null,
      lastRefreshedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      ...overrides,
    },
    categories: [{ code: 'BEACH', name: 'Biển' }],
    tags: ['biển đẹp'],
    images: [
      {
        imageUrl: 'https://cdn.example.com/mykhe.webp',
        imageOrder: 0,
        altText: 'Mỹ Khê',
        attributionText: null,
      },
    ],
    price: {
      minPrice: 0,
      maxPrice: 0,
      currency: 'VND',
      pricingUnit: 'PER_PERSON',
      description: 'Miễn phí',
    },
  };
}

describe('PlaceCatalogSyncQueue', () => {
  const config = {
    get: jest.fn((key: string) => (key === 'NODE_ENV' ? 'test' : undefined)),
  } as unknown as ConfigService;

  it('pushes TEXT_UPSERT with mapped PlaceData for an active place', async () => {
    const syncCatalogPlace = jest.fn().mockResolvedValue({
      status: 'ENQUEUED',
      placeId: '11111111-1111-4111-8111-111111111111',
      revision: 10,
    });
    const places = {
      findDetailsById: jest.fn().mockResolvedValue(makeDetails()),
      registerCatalogChangeListener: jest.fn(() => jest.fn()),
    } as unknown as PlacesService;
    const ai = { syncCatalogPlace } as unknown as TravelAiIntegration;

    const queue = new PlaceCatalogSyncQueue(config, places, ai);
    await queue.processJob({
      placeId: '11111111-1111-4111-8111-111111111111',
      operation: 'UPSERT',
      revision: 10,
    });

    expect(syncCatalogPlace).toHaveBeenCalledWith(
      expect.objectContaining({
        backendPlaceId: '11111111-1111-4111-8111-111111111111',
        revision: 10,
        operation: 'TEXT_UPSERT',
        place: expect.objectContaining({
          place_id: '11111111-1111-4111-8111-111111111111',
          name: 'Bãi biển Mỹ Khê',
          place_type: 'Attraction',
          city: 'Đà Nẵng',
          active: true,
        }),
      }),
    );
  });

  it('pushes TEXT_DELETE when place becomes INACTIVE or is missing', async () => {
    const syncCatalogPlace = jest.fn().mockResolvedValue({
      status: 'ENQUEUED',
      placeId: '11111111-1111-4111-8111-111111111111',
      revision: 11,
    });
    const places = {
      findDetailsById: jest
        .fn()
        .mockResolvedValueOnce(makeDetails({ status: PlaceStatus.INACTIVE }))
        .mockRejectedValueOnce(
          new PlaceNotFoundException('11111111-1111-4111-8111-111111111111'),
        ),
      registerCatalogChangeListener: jest.fn(() => jest.fn()),
    } as unknown as PlacesService;
    const ai = { syncCatalogPlace } as unknown as TravelAiIntegration;

    const queue = new PlaceCatalogSyncQueue(config, places, ai);
    await queue.processJob({
      placeId: '11111111-1111-4111-8111-111111111111',
      operation: 'UPSERT',
      revision: 11,
    });
    await queue.processJob({
      placeId: '11111111-1111-4111-8111-111111111111',
      operation: 'UPSERT',
      revision: 12,
    });

    expect(syncCatalogPlace).toHaveBeenNthCalledWith(1, {
      backendPlaceId: '11111111-1111-4111-8111-111111111111',
      externalPlaceId: null,
      revision: 11,
      operation: 'TEXT_DELETE',
      place: null,
    });
    expect(syncCatalogPlace).toHaveBeenNthCalledWith(2, {
      backendPlaceId: '11111111-1111-4111-8111-111111111111',
      revision: 12,
      operation: 'TEXT_DELETE',
      place: null,
    });
  });

  it('registers catalog change listener on module init and unsubscribes on destroy', async () => {
    const unsubscribe = jest.fn();
    const registerCatalogChangeListener = jest.fn(() => unsubscribe);
    const places = {
      registerCatalogChangeListener,
    } as unknown as PlacesService;
    const queue = new PlaceCatalogSyncQueue(
      config,
      places,
      {} as TravelAiIntegration,
    );

    queue.onModuleInit();
    expect(registerCatalogChangeListener).toHaveBeenCalledTimes(1);

    await queue.onModuleDestroy();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
