import sharp from 'sharp';
import type { ImageStorage } from '../../media/image-storage.interface';
import {
  PlaceEntity,
  PlaceSourceType,
  PlaceStatus,
} from '../entities/place.entity';
import {
  CoordinatePairRequiredException,
  EmptyPlaceUpdateException,
  ExternalProviderConflictException,
} from '../exceptions/place.exceptions';
import { InvalidPlaceImageException, PlaceImageNotFoundException } from '../exceptions/place-image.exceptions';
import type { PlaceRepository } from '../interfaces/place.repository.interface';
import { ListPlaceReviewsRequest } from '../dtos/requests/list-place-reviews.request';
import { ListPlacesRequest } from '../dtos/requests/list-places.request';
import { MapPlacesRequest } from '../dtos/requests/map-places.request';
import { PlacesService } from './places.service';

const place = (overrides: Partial<PlaceEntity> = {}): PlaceEntity =>
  Object.assign(new PlaceEntity(), {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Hoan Kiem Lake',
    description: null,
    address: 'Hoan Kiem, Hanoi',
    city: 'Hanoi',
    countryCode: 'VN',
    provinceCode: 'HN',
    timezone: 'Asia/Ho_Chi_Minh',
    latitude: 21.0285,
    longitude: 105.8542,
    status: PlaceStatus.ACTIVE,
    averageRating: 0,
    reviewCount: 0,
    externalProviderId: null,
    openingHours: null,
    estimatedVisitDurationMinutes: null,
    amenities: [],
    bestVisitTimes: [],
    suitableFor: [],
    contactPhone: null,
    contactWebsite: null,
    sourceType: PlaceSourceType.MANUAL,
    sourceProvider: null,
    sourceUrl: null,
    attributionText: null,
    licenseCode: null,
    lastRefreshedAt: null,
    catalogVersion: 1,
    ...overrides,
  });

describe('PlacesService', () => {
  let repository: jest.Mocked<PlaceRepository>;
  let service: PlacesService;
  let storage: jest.Mocked<ImageStorage>;
  let createPlace: jest.MockedFunction<PlaceRepository['create']>;
  let savePlace: jest.MockedFunction<PlaceRepository['save']>;

  beforeEach(() => {
    createPlace = jest.fn();
    savePlace = jest.fn();
    repository = {
      findById: jest.fn(),
      findImageObjectKey: jest.fn(),
      findDetailsById: jest.fn(),
      findActiveDetailsByIds: jest.fn(),
      resolveAiPlaceIds: jest.fn(),
      findByExternalProviderId: jest.fn(),
      findPage: jest.fn(),
      findSimilarPlaces: jest.fn(),
      findPlaceReviews: jest.fn(),
      findMapPoints: jest.fn(),
      findCatalogOptions: jest.fn(),
      findPreferenceOptions: jest.fn(),
      create: createPlace,
      save: savePlace,
      delete: jest.fn(),
    };
    storage = { put: jest.fn(), get: jest.fn(), delete: jest.fn() };
    service = new PlacesService(repository, storage);
  });

  it('normalizes place data and initializes the rating', async () => {
    const saved = place();
    repository.findByExternalProviderId.mockResolvedValue(null);
    createPlace.mockResolvedValue(saved);

    await expect(
      service.create({
        name: ' Hoan Kiem Lake ',
        address: ' Hoan Kiem, Hanoi ',
        countryCode: 'vn',
        provinceCode: 'hn',
        timezone: 'Asia/Ho_Chi_Minh',
        latitude: 21.0285,
        longitude: 105.8542,
        status: PlaceStatus.ACTIVE,
        externalProviderId: ' google-place-1 ',
      }),
    ).resolves.toBe(saved);

    expect(createPlace).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Hoan Kiem Lake',
        address: 'Hoan Kiem, Hanoi',
        countryCode: 'VN',
        provinceCode: 'HN',
        averageRating: 0,
        externalProviderId: 'google-place-1',
      }),
      {},
    );
  });

  it('encodes an uploaded image and saves its stored metadata with the place', async () => {
    const saved = place();
    const buffer = await sharp({ create: { width: 4, height: 3, channels: 3, background: 'navy' } }).png().toBuffer();
    createPlace.mockResolvedValue(saved);

    await expect(service.create({
      name: saved.name,
      latitude: 21.0285,
      longitude: 105.8542,
      status: PlaceStatus.ACTIVE,
      imageAltText: ' Lake view ',
    }, { buffer, mimetype: 'image/png' })).resolves.toBe(saved);

    const [key, stored, type] = storage.put.mock.calls[0];
    expect(key).toMatch(/^places\/[a-f0-9-]+\.webp$/);
    expect(type).toBe('image/webp');
    expect((await sharp(stored).metadata()).format).toBe('webp');
    expect(createPlace.mock.calls[0][1]).toEqual({
      imageAltText: 'Lake view',
      uploadedImage: { objectKey: key, byteSize: stored.length, width: 4, height: 3 },
    });
  });

  it('rejects invalid image bytes before uploading or saving', async () => {
    await expect(service.create({
      name: 'Broken image', latitude: 21, longitude: 105, status: PlaceStatus.ACTIVE,
    }, { buffer: Buffer.from('not an image'), mimetype: 'image/png' })).rejects.toBeInstanceOf(InvalidPlaceImageException);

    expect(storage.put.mock.calls).toHaveLength(0);
    expect(createPlace).not.toHaveBeenCalled();
  });

  it('cleans up a newly uploaded image when updating the place fails', async () => {
    const existing = place();
    repository.findById.mockResolvedValue(existing);
    savePlace.mockRejectedValue(new Error('Save failed'));
    const buffer = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'navy' } }).png().toBuffer();

    await expect(service.update(existing.id, {}, { buffer, mimetype: 'image/png' })).rejects.toThrow('Save failed');
    expect(storage.delete.mock.calls).toEqual([[storage.put.mock.calls[0][0]]]);
  });

  it('reads storage only for an image linked to the requested place', async () => {
    const existing = place();
    repository.findImageObjectKey.mockResolvedValueOnce(null).mockResolvedValueOnce('places/test.webp');
    const data = Buffer.from('image');
    storage.get.mockResolvedValue(data);

    await expect(service.readImage(existing.id, 'unlinked')).rejects.toBeInstanceOf(PlaceImageNotFoundException);
    await expect(service.readImage(existing.id, 'linked')).resolves.toBe(data);
    expect(storage.get.mock.calls).toEqual([['places/test.webp']]);
  });

  it('requires latitude and longitude when creating', async () => {
    await expect(
      service.create({
        name: 'Incomplete coordinates',
        latitude: 21.0285,
        longitude: undefined as unknown as number,
        status: PlaceStatus.ACTIVE,
      }),
    ).rejects.toBeInstanceOf(CoordinatePairRequiredException);
    expect(createPlace).not.toHaveBeenCalled();
  });

  it('rejects a duplicate external provider identifier', async () => {
    repository.findByExternalProviderId.mockResolvedValue(place());

    await expect(
      service.create({
        name: 'Duplicate provider',
        latitude: 21.0285,
        longitude: 105.8542,
        externalProviderId: 'google-place-1',
        status: PlaceStatus.ACTIVE,
      }),
    ).rejects.toBeInstanceOf(ExternalProviderConflictException);
  });

  it('does not allow only one coordinate to be cleared', async () => {
    repository.findById.mockResolvedValue(place());

    await expect(
      service.update('11111111-1111-4111-8111-111111111111', {
        latitude: null,
      }),
    ).rejects.toBeInstanceOf(CoordinatePairRequiredException);
    expect(savePlace).not.toHaveBeenCalled();
  });

  it('does not allow both coordinates to be cleared', async () => {
    const existing = place();
    repository.findById.mockResolvedValue(existing);

    await expect(
      service.update(existing.id, {
        latitude: null as unknown as number,
        longitude: null as unknown as number,
      }),
    ).rejects.toBeInstanceOf(CoordinatePairRequiredException);
    expect(savePlace).not.toHaveBeenCalled();
  });

  it('rejects an empty update', async () => {
    await expect(
      service.update('11111111-1111-4111-8111-111111111111', {}),
    ).rejects.toBeInstanceOf(EmptyPlaceUpdateException);
  });

  it('passes public discovery filters to the repository', async () => {
    repository.findPage.mockResolvedValue({ items: [], total: 0 });
    const query = Object.assign(new ListPlacesRequest(), {
      page: 2,
      limit: 10,
      search: 'cầu',
      city: 'Đà Nẵng',
      categoryCode: 'ATTRACTION',
      status: PlaceStatus.ACTIVE,
      sortBy: 'averageRating' as const,
      sortOrder: 'DESC' as const,
    });

    await service.findPage(query);

    expect(repository.findPage).toHaveBeenCalledWith({
      page: 2,
      limit: 10,
      search: 'cầu',
      city: 'Đà Nẵng',
      categoryCode: 'ATTRACTION',
      status: PlaceStatus.ACTIVE,
      countryCode: undefined,
      provinceCode: undefined,
      minRating: undefined,
      sortBy: 'averageRating',
      sortOrder: 'DESC',
    });
  });

  it.each([
    [8, 40],
    [10, 80],
    [12, 120],
    [14, 200],
  ])('limits map points for zoom %i to %i', async (zoom, limit) => {
    repository.findMapPoints.mockResolvedValue([]);
    const query = Object.assign(new MapPlacesRequest(), {
      bbox: [108.12, 15.95, 108.3, 16.15] as [number, number, number, number],
      zoom,
      categoryCodes: ['ATTRACTION', 'RESTAURANT'],
    });

    await service.findMapPoints(query);

    expect(repository.findMapPoints).toHaveBeenCalledWith({
      west: 108.12,
      south: 15.95,
      east: 108.3,
      north: 16.15,
      categoryCodes: ['ATTRACTION', 'RESTAURANT'],
      limit: limit + 1,
      includeCardDetails: false,
    });
  });

  it('requests card details for a card viewport without changing its point budget', async () => {
    repository.findMapPoints.mockResolvedValue([]);

    await service.findMapPoints(
      Object.assign(new MapPlacesRequest(), {
        bbox: [108.12, 15.95, 108.3, 16.15] as [number, number, number, number],
        zoom: 12,
        categoryCodes: [],
        view: 'card',
      }),
    );

    expect(repository.findMapPoints).toHaveBeenCalledWith(expect.objectContaining({
      limit: 121,
      includeCardDetails: true,
    }));
  });

  it('returns only the zoom budget and marks a truncated viewport', async () => {
    repository.findMapPoints.mockResolvedValue(
      Array.from({ length: 41 }, (_, index) => ({
        id: String(index),
        name: `Place ${index}`,
        categoryCode: 'ATTRACTION',
        categoryName: 'Điểm tham quan',
        latitude: 16 + index / 10_000,
        longitude: 108 + index / 10_000,
      })),
    );

    const result = await service.findMapPoints(
      Object.assign(new MapPlacesRequest(), {
        bbox: [108.12, 15.95, 108.3, 16.15] as [number, number, number, number],
        zoom: 8,
        categoryCodes: [],
      }),
    );

    expect(result.items).toHaveLength(40);
    expect(result).toMatchObject({ limit: 40, truncated: true });
  });

  it('loads similar places after verifying the target place exists', async () => {
    const target = place();
    const similar = place({ id: '22222222-2222-4222-8222-222222222222', name: 'West Lake' });
    repository.findById.mockResolvedValue(target);
    repository.findSimilarPlaces.mockResolvedValue([
      {
        place: similar,
        category: 'ATTRACTION',
        categories: [{ code: 'ATTRACTION', name: 'Điểm tham quan' }],
        tags: ['Văn hóa', 'Thiên nhiên'],
        primaryImageUrl: null,
        price: null,
      },
    ]);

    const items = await service.findSimilarPlaces(target.id, 4);

    expect(repository.findById).toHaveBeenCalledWith(target.id);
    expect(repository.findSimilarPlaces).toHaveBeenCalledWith(target.id, 4);
    expect(items).toHaveLength(1);
    expect(items[0].tags).toEqual(['Văn hóa', 'Thiên nhiên']);
  });

  it('loads paginated place reviews with star filter', async () => {
    const target = place();
    repository.findById.mockResolvedValue(target);
    repository.findPlaceReviews.mockResolvedValue({
      items: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          placeId: target.id,
          userId: null,
          authorName: 'Anonymous',
          isAnonymous: true,
          rating: 5,
          content: 'Cảnh đẹp và yên bình.',
          occurredAt: new Date('2026-10-01T00:00:00.000Z'),
        },
      ],
      total: 1,
      summary: {
        averageRating: 5,
        totalCount: 1,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
      },
    });

    const query = Object.assign(new ListPlaceReviewsRequest(), {
      page: 1,
      limit: 10,
      rating: 5,
    });
    const result = await service.findPlaceReviews(target.id, query);

    expect(repository.findPlaceReviews).toHaveBeenCalledWith(target.id, {
      page: 1,
      limit: 10,
      rating: 5,
    });
    expect(result.items[0]).toMatchObject({
      authorName: 'Anonymous',
      isAnonymous: true,
    });
  });

  it('forwards ids filter on findPage', async () => {
    const ids = ['11111111-1111-4111-8111-111111111111'];
    repository.findPage.mockResolvedValue({ items: [], total: 0 });
    const query = Object.assign(new ListPlacesRequest(), {
      page: 1,
      limit: 20,
      ids,
    });

    await service.findPage(query);

    expect(repository.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ ids }),
    );
  });

  it('caches place details and options and bumps cache version on write', async () => {
    const store = new Map<string, unknown>();
    const cache = {
      get: jest.fn(async (key: string) => store.get(key)),
      set: jest.fn(async (key: string, value: unknown) => {
        store.set(key, value);
      }),
      del: jest.fn(async (key: string) => {
        store.delete(key);
      }),
    };
    const cachedService = new PlacesService(
      repository,
      storage,
      cache as unknown as ConstructorParameters<typeof PlacesService>[2],
    );
    const target = place();
    repository.findCatalogOptions.mockResolvedValue({
      cities: ['Đà Nẵng'],
      categories: [],
      topics: [],
    });
    repository.findDetailsById.mockResolvedValue({
      place: target,
      category: null,
      primaryImageUrl: null,
      images: [],
      price: null,
    });
    repository.findById.mockResolvedValue(target);
    savePlace.mockResolvedValue(target);

    await cachedService.findCatalogOptions();
    await cachedService.findCatalogOptions();
    expect(repository.findCatalogOptions).toHaveBeenCalledTimes(1);

    await cachedService.findDetailsById(target.id);
    await cachedService.findDetailsById(target.id);
    expect(repository.findDetailsById).toHaveBeenCalledTimes(1);

    await cachedService.update(target.id, { name: 'Updated Lake' });
    await cachedService.findDetailsById(target.id);
    expect(repository.findDetailsById).toHaveBeenCalledTimes(2);
  });
});
