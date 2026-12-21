import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConfigService } from '@nestjs/config';
import type { Cache } from 'cache-manager';
import { randomUUID } from 'node:crypto';
import {
  hashCacheKey,
  safeCacheGet,
  safeCacheSet,
} from '../../../common/cache/cache-helpers';
import type { ImageStorage } from '../../media/image-storage.interface';
import { normalizeLodgingImage, type UploadedLodgingImage } from '../../media/normalize-lodging-image';
import { CreatePlaceRequest } from '../dtos/requests/create-place.request';
import { ListPlaceReviewsRequest } from '../dtos/requests/list-place-reviews.request';
import { ListPlacesRequest } from '../dtos/requests/list-places.request';
import { MapPlacesRequest, MapPlacesView } from '../dtos/requests/map-places.request';
import { UpdatePlaceRequest } from '../dtos/requests/update-place.request';
import { PlaceEntity, PlaceSourceType } from '../entities/place.entity';
import { InvalidPlaceImageException, PlaceImageNotFoundException } from '../exceptions/place-image.exceptions';
import { PLACE_IMAGE_STORAGE } from '../integrations/s3-place-image.storage';
import {
  CoordinatePairRequiredException,
  EmptyPlaceUpdateException,
  ExternalProviderConflictException,
  InvalidPlacePriceException,
  PlaceNotFoundException,
} from '../exceptions/place.exceptions';
import { PLACE_REPOSITORY } from '../interfaces/place.repository.interface';
import type {
  PlaceCatalogOptions,
  PlaceCatalogWriteData,
  PlaceDetailsData,
  MapPlaceResult,
  PlacePage,
  PlaceRepository,
  PlaceReviewsPageData,
  PlaceSummaryData,
} from '../interfaces/place.repository.interface';

export interface PlaceCatalogChangeEvent {
  placeId: string;
  operation: 'UPSERT' | 'DELETE';
}

export type PlaceCatalogChangeListener = (
  event: PlaceCatalogChangeEvent,
) => void | Promise<void>;

const DEFAULT_PLACES_CACHE_TTL_MS = 300_000;
const PLACES_LIST_CACHE_TTL_MS = 120_000;
const PLACES_MAP_CACHE_TTL_MS = 60_000;
const PLACES_VERSION_KEY = 'places:version';
const PLACES_VERSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class PlacesService {
  private readonly logger = new Logger(PlacesService.name);
  private readonly catalogChangeListeners = new Set<PlaceCatalogChangeListener>();

  constructor(
    @Inject(PLACE_REPOSITORY)
    private readonly repository: PlaceRepository,
    @Inject(PLACE_IMAGE_STORAGE)
    private readonly storage: ImageStorage,
    @Optional() @Inject(CACHE_MANAGER) private readonly cache?: Cache,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private get placesCacheTtlMs(): number {
    return (
      this.config?.get<number>('PLACES_CACHE_TTL_MS') ??
      DEFAULT_PLACES_CACHE_TTL_MS
    );
  }

  private async getCacheVersion(): Promise<string> {
    return (
      (await safeCacheGet<string>(
        this.cache,
        PLACES_VERSION_KEY,
        this.logger,
      )) ?? 'v0'
    );
  }

  private async invalidatePlacesCache(): Promise<void> {
    if (!this.cache) return;
    await safeCacheSet(
      this.cache,
      PLACES_VERSION_KEY,
      randomUUID().slice(0, 12),
      PLACES_VERSION_TTL_MS,
      this.logger,
    );
  }

  registerCatalogChangeListener(
    listener: PlaceCatalogChangeListener,
  ): () => void {
    this.catalogChangeListeners.add(listener);
    return () => {
      this.catalogChangeListeners.delete(listener);
    };
  }

  notifyCatalogChanged(event: PlaceCatalogChangeEvent): void {
    for (const listener of this.catalogChangeListeners) {
      try {
        const result = listener(event);
        if (result && typeof result.then === 'function') {
          result.catch((error: unknown) => {
            this.logger.warn(
              `Place catalog change listener failed for ${event.placeId}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          });
        }
      } catch (error) {
        this.logger.warn(
          `Place catalog change listener threw for ${event.placeId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  async create(input: CreatePlaceRequest, file?: UploadedLodgingImage): Promise<PlaceEntity> {
    const externalProviderId = this.normalizeNullable(input.externalProviderId);
    await this.assertProviderAvailable(externalProviderId);

    const latitude = input.latitude;
    const longitude = input.longitude;
    this.assertCoordinatePair(latitude, longitude);

    this.assertReferencePrice(input.referencePrice);
    const data = {
      name: input.name.trim(),
      description: this.normalizeNullable(input.description),
      address: this.normalizeNullable(input.address),
      city: this.normalizeNullable(input.city),
      countryCode: this.normalizeCode(input.countryCode),
      provinceCode: this.normalizeCode(input.provinceCode),
      timezone: this.normalizeNullable(input.timezone),
      latitude,
      longitude,
      status: input.status,
      averageRating: 0,
      reviewCount: 0,
      openingHours: input.openingTime
        ? { display: input.openingTime.trim() }
        : null,
      estimatedVisitDurationMinutes: null,
      amenities: [],
      bestVisitTimes: [],
      suitableFor: [],
      contactPhone: null,
      contactWebsite: null,
      // shortcut: legacy requests do not identify the provider, require it when the UC06 provider contract is expanded.
      sourceType: externalProviderId
        ? PlaceSourceType.PROVIDER
        : PlaceSourceType.MANUAL,
      sourceProvider: externalProviderId ? 'LEGACY' : null,
      externalProviderId,
      sourceUrl: null,
      attributionText: null,
      licenseCode: null,
      lastRefreshedAt: null,
    };
    const created = await this.writeWithImage(input, file, (catalog) =>
      this.repository.create(data, catalog),
    );
    await this.invalidatePlacesCache();
    this.notifyCatalogChanged({ placeId: created.id, operation: 'UPSERT' });
    return created;
  }

  async findCatalogOptions(): Promise<PlaceCatalogOptions> {
    const version = await this.getCacheVersion();
    const key = `places:options:${version}`;
    const cached = await safeCacheGet<PlaceCatalogOptions>(
      this.cache,
      key,
      this.logger,
    );
    if (cached) return cached;
    const options = await this.repository.findCatalogOptions();
    await safeCacheSet(
      this.cache,
      key,
      options,
      this.placesCacheTtlMs,
      this.logger,
    );
    return options;
  }

  findPreferenceOptions(): Promise<PlaceCatalogOptions> {
    return this.repository.findPreferenceOptions();
  }

  async findPage(
    input: ListPlacesRequest,
    rankedIds?: readonly string[],
  ): Promise<PlacePage> {
    const options = {
      page: input.page,
      limit: input.limit,
      search: input.search,
      city: input.city,
      categoryCode: input.categoryCode,
      status: input.status,
      countryCode: input.countryCode,
      provinceCode: input.provinceCode,
      minRating: input.minRating,
      sortBy: input.sortBy,
      sortOrder: input.sortOrder,
      ...(input.ids && { ids: input.ids }),
      ...(rankedIds && { rankedIds }),
    };
    const version = await this.getCacheVersion();
    const key = `places:list:${version}:${hashCacheKey(JSON.stringify(options))}`;
    const cached = await safeCacheGet<PlacePage>(this.cache, key, this.logger);
    if (cached) return cached;
    const page = await this.repository.findPage(options);
    await safeCacheSet(
      this.cache,
      key,
      page,
      Math.min(PLACES_LIST_CACHE_TTL_MS, this.placesCacheTtlMs),
      this.logger,
    );
    return page;
  }

  async findMapPoints(input: MapPlacesRequest): Promise<MapPlaceResult> {
    const limit = this.mapPointLimit(input.zoom);
    const [west, south, east, north] = input.bbox;
    const mapParams = {
      west,
      south,
      east,
      north,
      categoryCodes: input.categoryCodes,
      limit: limit + 1,
      includeCardDetails: input.view === MapPlacesView.CARD,
    };
    const version = await this.getCacheVersion();
    const key = `places:map:${version}:${hashCacheKey(JSON.stringify({ zoom: input.zoom, ...mapParams }))}`;
    const cached = await safeCacheGet<MapPlaceResult>(
      this.cache,
      key,
      this.logger,
    );
    if (cached) return cached;
    const points = await this.repository.findMapPoints(mapParams);
    const result: MapPlaceResult = {
      items: points.slice(0, limit),
      limit,
      truncated: points.length > limit,
    };
    await safeCacheSet(
      this.cache,
      key,
      result,
      Math.min(PLACES_MAP_CACHE_TTL_MS, this.placesCacheTtlMs),
      this.logger,
    );
    return result;
  }

  async findById(id: string): Promise<PlaceEntity> {
    const place = await this.repository.findById(id);
    if (!place) throw new PlaceNotFoundException(id);
    return place;
  }

  async findDetailsById(id: string): Promise<PlaceDetailsData> {
    const version = await this.getCacheVersion();
    const key = `places:detail:${version}:${id}`;
    const cached = await safeCacheGet<PlaceDetailsData>(
      this.cache,
      key,
      this.logger,
    );
    if (cached) return cached;
    const place = await this.repository.findDetailsById(id);
    if (!place) throw new PlaceNotFoundException(id);
    await safeCacheSet(
      this.cache,
      key,
      place,
      this.placesCacheTtlMs,
      this.logger,
    );
    return place;
  }

  async findSimilarPlaces(id: string, limit = 4): Promise<PlaceSummaryData[]> {
    const version = await this.getCacheVersion();
    const key = `places:similar:${version}:${id}:${limit}`;
    const cached = await safeCacheGet<PlaceSummaryData[]>(
      this.cache,
      key,
      this.logger,
    );
    if (cached) return cached;
    await this.findById(id);
    const similar = await this.repository.findSimilarPlaces(id, limit);
    await safeCacheSet(
      this.cache,
      key,
      similar,
      this.placesCacheTtlMs,
      this.logger,
    );
    return similar;
  }

  async findPlaceReviews(
    id: string,
    query: ListPlaceReviewsRequest,
  ): Promise<PlaceReviewsPageData> {
    await this.findById(id);
    return this.repository.findPlaceReviews(id, {
      page: query.page,
      limit: query.limit,
      rating: query.rating,
    });
  }

  findActiveDetailsByIds(ids: string[]): Promise<PlaceDetailsData[]> {
    return this.repository.findActiveDetailsByIds(ids);
  }

  resolveAiPlaceIds(ids: string[]): Promise<Record<string, string>> {
    return this.repository.resolveAiPlaceIds(ids);
  }

  findAllActiveIds(limit = 500, offset = 0): Promise<string[]> {
    return this.repository.findAllActiveIds
      ? this.repository.findAllActiveIds(limit, offset)
      : Promise.resolve([]);
  }

  async update(id: string, input: UpdatePlaceRequest, file?: UploadedLodgingImage): Promise<PlaceEntity> {
    if (!file && this.isEmptyUpdate(input)) throw new EmptyPlaceUpdateException();
    const place = await this.findById(id);
    this.assertReferencePrice(input.referencePrice);

    const nextLatitude =
      input.latitude === undefined ? place.latitude : input.latitude;
    const nextLongitude =
      input.longitude === undefined ? place.longitude : input.longitude;
    this.assertCoordinatePair(nextLatitude, nextLongitude);

    if (input.externalProviderId !== undefined) {
      const externalProviderId = this.normalizeNullable(
        input.externalProviderId,
      );
      if (externalProviderId !== place.externalProviderId) {
        await this.assertProviderAvailable(externalProviderId, place.id);
      }
      place.externalProviderId = externalProviderId;
    }

    if (input.name !== undefined) place.name = input.name.trim();
    if (input.description !== undefined) {
      place.description = this.normalizeNullable(input.description);
    }
    if (input.address !== undefined) {
      place.address = this.normalizeNullable(input.address);
    }
    if (input.city !== undefined) {
      place.city = this.normalizeNullable(input.city);
    }
    if (input.countryCode !== undefined) {
      place.countryCode = this.normalizeCode(input.countryCode);
    }
    if (input.provinceCode !== undefined) {
      place.provinceCode = this.normalizeCode(input.provinceCode);
    }
    if (input.timezone !== undefined) {
      place.timezone = this.normalizeNullable(input.timezone);
    }
    if (input.latitude !== undefined) place.latitude = input.latitude;
    if (input.longitude !== undefined) place.longitude = input.longitude;
    if (input.status !== undefined) place.status = input.status;
    if (input.openingTime !== undefined) {
      const display = this.normalizeNullable(input.openingTime);
      place.openingHours = display ? { display } : null;
    }

    const updated = await this.writeWithImage(input, file, (catalog) =>
      this.repository.save(place, catalog),
    );
    await this.invalidatePlacesCache();
    this.notifyCatalogChanged({ placeId: updated.id, operation: 'UPSERT' });
    return updated;
  }

  async delete(id: string): Promise<void> {
    const place = await this.findById(id);
    await this.repository.delete(place);
    await this.invalidatePlacesCache();
    this.notifyCatalogChanged({ placeId: place.id, operation: 'DELETE' });
  }

  async readImage(placeId: string, imageId: string): Promise<Buffer> {
    const key = await this.repository.findImageObjectKey(placeId, imageId);
    if (!key) throw new PlaceImageNotFoundException();
    return this.storage.get(key);
  }

  private async writeWithImage(
    input: CreatePlaceRequest | UpdatePlaceRequest,
    file: UploadedLodgingImage | undefined,
    write: (catalog: PlaceCatalogWriteData) => Promise<PlaceEntity>,
  ): Promise<PlaceEntity> {
    const catalog = this.catalogInput(input);
    if (!file) return write(catalog);

    let image: Awaited<ReturnType<typeof normalizeLodgingImage>>;
    try {
      image = await normalizeLodgingImage(file);
    } catch {
      throw new InvalidPlaceImageException();
    }

    const objectKey = `places/${randomUUID()}.webp`;
    await this.storage.put(objectKey, image.data, 'image/webp');
    try {
      return await write({
        ...catalog,
        uploadedImage: { objectKey, byteSize: image.size, width: image.width, height: image.height },
      });
    } catch (error) {
      try {
        await this.storage.delete(objectKey);
      } catch {
        this.logger.error('Failed to remove an unlinked place image');
      }
      throw error;
    }
  }

  private async assertProviderAvailable(
    externalProviderId: string | null,
    currentPlaceId?: string,
  ): Promise<void> {
    if (!externalProviderId) return;
    const duplicate =
      await this.repository.findByExternalProviderId(externalProviderId);
    if (duplicate && duplicate.id !== currentPlaceId) {
      throw new ExternalProviderConflictException();
    }
  }

  private assertCoordinatePair(
    latitude: number | null | undefined,
    longitude: number | null | undefined,
  ): void {
    if (latitude == null || longitude == null) {
      throw new CoordinatePairRequiredException();
    }
  }

  private isEmptyUpdate(input: UpdatePlaceRequest): boolean {
    return [
      input.name,
      input.description,
      input.address,
      input.city,
      input.countryCode,
      input.provinceCode,
      input.timezone,
      input.latitude,
      input.longitude,
      input.status,
      input.externalProviderId,
      input.openingTime,
      input.categoryCode,
      input.topicCodes,
      input.imageUrl,
      input.imageAltText,
      input.referencePrice,
    ].every((value) => value === undefined);
  }

  private catalogInput(input: CreatePlaceRequest | UpdatePlaceRequest): PlaceCatalogWriteData {
    return {
      ...(input.categoryCode !== undefined
        ? { categoryCodes: [input.categoryCode.trim().toUpperCase()] }
        : {}),
      ...(input.topicCodes !== undefined
        ? { topicCodes: input.topicCodes.map((code) => code.trim().toUpperCase()) }
        : {}),
      ...(input.imageUrl !== undefined
        ? { imageUrl: this.normalizeNullable(input.imageUrl) }
        : {}),
      ...(input.imageAltText !== undefined
        ? { imageAltText: this.normalizeNullable(input.imageAltText) }
        : {}),
      ...(input.referencePrice !== undefined
        ? {
            referencePrice: input.referencePrice
              ? {
                  ...input.referencePrice,
                  currency: input.referencePrice.currency.toUpperCase(),
                  pricingUnit: input.referencePrice.pricingUnit.trim(),
                  description: this.normalizeNullable(input.referencePrice.description),
                }
              : null,
          }
        : {}),
    };
  }

  private assertReferencePrice(
    referencePrice: CreatePlaceRequest['referencePrice'] | UpdatePlaceRequest['referencePrice'],
  ): void {
    if (referencePrice && referencePrice.maxPrice < referencePrice.minPrice) {
      throw new InvalidPlacePriceException();
    }
  }

  private normalizeNullable(value?: string | null): string | null {
    if (value === undefined || value === null) return null;
    return value.trim() || null;
  }

  private normalizeCode(value?: string | null): string | null {
    const normalized = this.normalizeNullable(value);
    return normalized?.toUpperCase() ?? null;
  }
  private mapPointLimit(zoom: number): number {
    if (zoom <= 9) return 40;
    if (zoom <= 11) return 80;
    if (zoom <= 13) return 120;
    return 200;
  }
}
