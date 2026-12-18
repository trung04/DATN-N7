import {
  PlaceEntity,
  PlaceOpeningHours,
  PlaceSourceType,
  PlaceStatus,
} from '../entities/place.entity';

export const PLACE_REPOSITORY = Symbol('PLACE_REPOSITORY');

export type PlaceSortField = 'name' | 'averageRating' | 'status';

export interface FindPlacesOptions {
  page: number;
  limit: number;
  search?: string;
  city?: string;
  categoryCode?: string;
  status?: PlaceStatus;
  countryCode?: string;
  provinceCode?: string;
  minRating?: number;
  sortBy: PlaceSortField;
  sortOrder: 'ASC' | 'DESC';
  ids?: readonly string[];
  rankedIds?: readonly string[];
}

export interface PlacePage {
  items: PlaceSummaryData[];
  total: number;
}

export interface FindMapPlacesOptions {
  west: number;
  south: number;
  east: number;
  north: number;
  categoryCodes: readonly string[];
  limit: number;
  includeCardDetails: boolean;
}

export interface MapPlacePointData {
  id: string;
  name: string;
  categoryCode: string | null;
  categoryName: string | null;
  latitude: number;
  longitude: number;
  address?: string | null;
  city?: string | null;
  description?: string | null;
  averageRating?: number;
  reviewCount?: number;
  estimatedVisitDurationMinutes?: number | null;
  primaryImageUrl?: string | null;
  openingHours?: PlaceOpeningHours | null;
  price?: (PlacePriceData & { isFree: boolean }) | null;
}

export interface MapPlaceResult {
  items: MapPlacePointData[];
  limit: number;
  truncated: boolean;
}

export interface PlaceCategoryData {
  code: string;
  name: string;
}

export interface PlaceImageData {
  imageUrl: string;
  imageOrder: number;
  altText: string | null;
  attributionText: string | null;
}

export interface PlacePriceData {
  minPrice: number;
  maxPrice: number;
  currency: string;
  pricingUnit: string;
  description: string | null;
}

export interface PlaceReferencePriceData extends PlacePriceData {
  id: string;
  costType: string;
  priceSource: string | null;
  validFrom: string | null;
  validUntil: string | null;
}

export interface PlaceSummaryData {
  place: PlaceEntity;
  category: string | null;
  categories?: PlaceCategoryData[];
  tags?: string[];
  primaryImageUrl: string | null;
  price: PlacePriceData | null;
}

export interface PlaceDetailsData extends PlaceSummaryData {
  categories: PlaceCategoryData[];
  tags: string[];
  images: PlaceImageData[];
  referencePrices?: PlaceReferencePriceData[];
}

export interface FindPlaceReviewsOptions {
  page: number;
  limit: number;
  rating?: number;
}

export interface PlaceReviewItemData {
  id: string;
  placeId: string;
  userId: string | null;
  authorName: string;
  isAnonymous: boolean;
  rating: number;
  content: string;
  occurredAt: Date;
}

export interface PlaceReviewDistributionData {
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
}

export interface PlaceReviewsPageData {
  items: PlaceReviewItemData[];
  total: number;
  summary: {
    averageRating: number;
    totalCount: number;
    distribution: PlaceReviewDistributionData;
  };
}

export interface PlaceCatalogOptions {
  cities: string[];
  cityCounts?: Record<string, number>;
  categories: PlaceCategoryData[];
  topics: PlaceCategoryData[];
}

export interface PlaceCatalogWriteData {
  categoryCodes?: string[];
  topicCodes?: string[];
  imageUrl?: string | null;
  uploadedImage?: {
    objectKey: string;
    byteSize: number;
    width: number;
    height: number;
  };
  imageAltText?: string | null;
  referencePrice?: {
    minPrice: number;
    maxPrice: number;
    currency: string;
    pricingUnit: string;
    description?: string | null;
  } | null;
}

export interface CreatePlaceData {
  name: string;
  description: string | null;
  address: string | null;
  city: string | null;
  countryCode: string | null;
  provinceCode: string | null;
  timezone: string | null;
  latitude: number | null;
  longitude: number | null;
  status: PlaceStatus;
  averageRating: number;
  reviewCount: number;
  openingHours: PlaceOpeningHours | null;
  estimatedVisitDurationMinutes: number | null;
  amenities: string[];
  bestVisitTimes: string[];
  suitableFor: string[];
  contactPhone: string | null;
  contactWebsite: string | null;
  sourceType: PlaceSourceType;
  sourceProvider: string | null;
  externalProviderId: string | null;
  sourceUrl: string | null;
  attributionText: string | null;
  licenseCode: string | null;
  lastRefreshedAt: Date | null;
}

export interface PlaceRepository {
  findById(id: string): Promise<PlaceEntity | null>;
  findImageObjectKey(placeId: string, imageId: string): Promise<string | null>;
  findDetailsById(id: string): Promise<PlaceDetailsData | null>;
  findActiveDetailsByIds(ids: string[]): Promise<PlaceDetailsData[]>;
  resolveAiPlaceIds(ids: string[]): Promise<Record<string, string>>;
  findAllActiveIds?(limit?: number, offset?: number): Promise<string[]>;
  findByExternalProviderId(
    externalProviderId: string,
  ): Promise<PlaceEntity | null>;
  findPage(options: FindPlacesOptions): Promise<PlacePage>;
  findSimilarPlaces(placeId: string, limit: number): Promise<PlaceSummaryData[]>;
  findPlaceReviews(
    placeId: string,
    options: FindPlaceReviewsOptions,
  ): Promise<PlaceReviewsPageData>;
  findMapPoints(options: FindMapPlacesOptions): Promise<MapPlacePointData[]>;
  findCatalogOptions(): Promise<PlaceCatalogOptions>;
  findPreferenceOptions(): Promise<PlaceCatalogOptions>;
  create(data: CreatePlaceData, catalog: PlaceCatalogWriteData): Promise<PlaceEntity>;
  save(place: PlaceEntity, catalog: PlaceCatalogWriteData): Promise<PlaceEntity>;
  delete(place: PlaceEntity): Promise<void>;
}
