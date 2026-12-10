import { PlaceStatus } from '../../places/entities/place.entity';
import type { PlaceDetailsData } from '../../places/interfaces/place.repository.interface';
import type { AiCatalogPlacePayload } from '../interfaces/travel-ai.integration';

const HOTEL_CATEGORY_PATTERN = /(hotel|resort|villa|motel|homestay|khách sạn)/i;
const RESTAURANT_CATEGORY_PATTERN =
  /(restaurant|cafe|café|nhà hàng|ăn uống|quán ăn|quán cà phê)/i;

function inferAiPlaceType(
  categories: Array<{ name: string }>,
): 'Hotel' | 'Restaurant' | 'Attraction' {
  if (categories.some((item) => HOTEL_CATEGORY_PATTERN.test(item.name))) {
    return 'Hotel';
  }
  if (categories.some((item) => RESTAURANT_CATEGORY_PATTERN.test(item.name))) {
    return 'Restaurant';
  }
  return 'Attraction';
}

function cleanTextList(values: readonly string[] | undefined, maxItems: number): string[] {
  if (!values?.length) return [];
  const unique = new Set<string>();
  for (const raw of values) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    unique.add(trimmed.slice(0, 200));
    if (unique.size >= maxItems) break;
  }
  return [...unique];
}

export function toAiCatalogPlacePayload(
  details: PlaceDetailsData,
): AiCatalogPlacePayload | null {
  const { place } = details;
  const name = place.name?.trim();
  const city = place.city?.trim();
  if (!name || !city) return null;

  const hasCoords =
    typeof place.latitude === 'number' &&
    Number.isFinite(place.latitude) &&
    typeof place.longitude === 'number' &&
    Number.isFinite(place.longitude);

  const imageUrls = details.images
    .map((img) => img.imageUrl?.trim())
    .filter((url): url is string => Boolean(url))
    .slice(0, 100);

  const rawMin = details.price?.minPrice ?? null;
  const rawMax = details.price?.maxPrice ?? null;
  const currency = details.price?.currency?.trim().toUpperCase();
  const hasPrice =
    rawMin !== null &&
    rawMax !== null &&
    Number.isFinite(rawMin) &&
    Number.isFinite(rawMax) &&
    rawMin >= 0 &&
    rawMax >= rawMin &&
    Boolean(currency && /^[A-Z]{3}$/.test(currency));

  const phone = place.contactPhone?.trim().slice(0, 30) || null;
  const website = place.contactWebsite?.trim().slice(0, 2000) || null;
  const openingDisplay =
    typeof place.openingHours?.display === 'string' &&
    place.openingHours.display.trim()
      ? place.openingHours.display.trim().slice(0, 5000)
      : null;

  const rating =
    typeof place.averageRating === 'number' &&
    Number.isFinite(place.averageRating) &&
    place.averageRating >= 1 &&
    place.averageRating <= 5
      ? Math.round(place.averageRating * 100) / 100
      : null;

  const aiPlaceId =
    place.sourceProvider === 'AI_CATALOG' && place.externalProviderId?.trim()
      ? place.externalProviderId.trim()
      : place.id;

  return {
    place_id: aiPlaceId,
    name: name.slice(0, 200),
    place_type: inferAiPlaceType(details.categories),
    city: city.slice(0, 200),
    address: place.address?.trim().slice(0, 2000) || null,
    latitude: hasCoords ? place.latitude : null,
    longitude: hasCoords ? place.longitude : null,
    description: place.description?.trim().slice(0, 20000) || null,
    categories: cleanTextList(
      details.categories.map((item) => item.name),
      100,
    ),
    amenities: cleanTextList(place.amenities, 100),
    tags: cleanTextList(details.tags, 100),
    best_visit_times: cleanTextList(place.bestVisitTimes, 20),
    suitable_for: cleanTextList(place.suitableFor, 30),
    rating,
    review_count: Math.max(0, Math.trunc(place.reviewCount || 0)),
    duration_minutes:
      typeof place.estimatedVisitDurationMinutes === 'number' &&
      place.estimatedVisitDurationMinutes > 0
        ? Math.trunc(place.estimatedVisitDurationMinutes)
        : null,
    opening_hours: openingDisplay,
    price: hasPrice
      ? {
          is_free: rawMin === 0 && rawMax === 0,
          min_price: rawMin,
          max_price: rawMax,
          currency: currency!,
        }
      : null,
    contact: phone || website ? { phone, website } : null,
    image_url: imageUrls[0] ?? null,
    image_urls: imageUrls,
    image_count: imageUrls.length,
    source: place.sourceProvider?.trim().slice(0, 20) || 'WEB_BACKEND',
    active: place.status === PlaceStatus.ACTIVE && !place.deletedAt,
  };
}
