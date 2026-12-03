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
  costType?: string;
  minPrice: number;
  maxPrice: number;
  currency: string;
  pricingUnit: string;
  description: string | null;
  priceSource?: string | null;
  confidenceScore?: number | null;
  validFrom?: string | null;
  validUntil?: string | null;
}

export interface PlaceSummaryData {
  place: PlaceEntity;
  category: string | null;
  primaryImageUrl: string | null;
  price: PlacePriceData | null;
}

export interface PlaceDetailsData extends PlaceSummaryData {
  categories: PlaceCategoryData[];
  topics?: PlaceCategoryData[];
  tags: string[];
  images: PlaceImageData[];
  referencePrices?: PlacePriceData[];
}

export interface PlaceCatalogOptions {
  cities: string[];
  categories: PlaceCategoryData[];
  topics: PlaceCategoryData[];
}

export interface PlaceReferencePriceWriteData {
  costType: string;
  minPrice: number;
  maxPrice: number;
  currency: string;
  pricingUnit: string;
  description?: string | null;
  priceSource?: string | null;
  confidenceScore?: number | null;
  validFrom?: string | null;
  validUntil?: string | null;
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
  referencePrices?: PlaceReferencePriceWriteData[];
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
  findByExternalProviderId(
    externalProviderId: string,
  ): Promise<PlaceEntity | null>;
  findPage(options: FindPlacesOptions): Promise<PlacePage>;
  findMapPoints(options: FindMapPlacesOptions): Promise<MapPlacePointData[]>;
  findCatalogOptions(): Promise<PlaceCatalogOptions>;
  findPreferenceOptions(): Promise<PlaceCatalogOptions>;
  create(data: CreatePlaceData, catalog: PlaceCatalogWriteData): Promise<PlaceEntity>;
  save(place: PlaceEntity, catalog: PlaceCatalogWriteData): Promise<PlaceEntity>;
  delete(place: PlaceEntity): Promise<void>;
}
