import {
  PlaceSourceType,
  PlaceStatus,
} from '../../entities/place.entity';

export class PlaceOpeningPeriodResponse {
  start: string;
  end: string;
}

export class PlaceWeeklyOpeningHoursResponse {
  monday?: PlaceOpeningPeriodResponse[];
  tuesday?: PlaceOpeningPeriodResponse[];
  wednesday?: PlaceOpeningPeriodResponse[];
  thursday?: PlaceOpeningPeriodResponse[];
  friday?: PlaceOpeningPeriodResponse[];
  saturday?: PlaceOpeningPeriodResponse[];
  sunday?: PlaceOpeningPeriodResponse[];
}

export class PlaceOpeningHoursResponse {
  display?: string;
  weekly?: PlaceWeeklyOpeningHoursResponse;
}

export class PlaceCategoryResponse {
  code: string;
  name: string;
}

export class PlaceImageResponse {
  imageUrl: string;
  isPrimary: boolean;
  altText: string | null;
  attributionText: string | null;
}

export class PlacePriceResponse {
  isFree: boolean;
  minPrice: number;
  maxPrice: number;
  currency: string;
  pricingUnit: string;
  description: string | null;
}

export class PlaceReferencePriceResponse extends PlacePriceResponse {
  id: string;
  costType: string;
  priceSource: string | null;
  validFrom: string | null;
  validUntil: string | null;
}

export class PlaceContactResponse {
  phone: string | null;
  website: string | null;
}

export class PlaceSourceResponse {
  type: PlaceSourceType;
  provider: string | null;
  sourceUrl: string | null;
  attributionText: string | null;
  licenseCode: string | null;
  lastRefreshedAt: string | null;
}

export class PlaceSummaryResponse {
  id: string;
  name: string;
  city: string | null;
  category: string | null;
  categories: PlaceCategoryResponse[];
  tags: string[];
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  status: PlaceStatus;
  averageRating: number;
  reviewCount: number;
  estimatedVisitDurationMinutes: number | null;
  primaryImageUrl: string | null;
  price: PlacePriceResponse | null;
}

export class PlaceResponse extends PlaceSummaryResponse {
  description: string | null;
  countryCode: string | null;
  provinceCode: string | null;
  timezone: string | null;
  amenities: string[];
  images: PlaceImageResponse[];
  referencePrices: PlaceReferencePriceResponse[];
  openingHours: PlaceOpeningHoursResponse | null;
  bestVisitTimes: string[];
  suitableFor: string[];
  contact: PlaceContactResponse;
  source: PlaceSourceResponse;
  catalogVersion: number;
}

export class SimilarPlacesResponse {
  data: PlaceSummaryResponse[];
}

export class PlaceReviewItemResponse {
  id: string;
  placeId: string;
  userId: string | null;
  authorName: string;
  isAnonymous: boolean;
  rating: number;
  content: string;
  occurredAt: string;
}

export class PlaceReviewDistributionResponse {
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
}

export class PlaceReviewSummaryResponse {
  averageRating: number;
  totalCount: number;
  distribution: PlaceReviewDistributionResponse;
}

export class PlaceReviewsPageResponse {
  data: PlaceReviewItemResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
  summary: PlaceReviewSummaryResponse;
}

export class PlaceListResponse {
  data: PlaceSummaryResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export class MapPlacePointResponse {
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
  openingHours?: PlaceOpeningHoursResponse | null;
  price?: PlacePriceResponse | null;
}

export class MapPlacesResponse {
  data: MapPlacePointResponse[];
  meta: {
    returned: number;
    limit: number;
    truncated: boolean;
    zoom: number;
  };
}
