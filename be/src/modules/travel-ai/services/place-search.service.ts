import { Inject, Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PlaceStatus } from '../../places/entities/place.entity';
import { PlaceMapper } from '../../places/mappers/place.mapper';
import { PlacesService } from '../../places/services/places.service';
import { SearchPlacesRequest } from '../dtos/requests/search-places.request';
import { TravelAiException } from '../exceptions/travel-ai.exceptions';
import { TRAVEL_AI } from '../interfaces/travel-ai.integration';
import type { TravelAiIntegration } from '../interfaces/travel-ai.integration';

@Injectable()
export class PlaceSearchService {
  private readonly logger = new Logger(PlaceSearchService.name);

  constructor(
    @Inject(TRAVEL_AI) private readonly integration: TravelAiIntegration,
    private readonly places: PlacesService,
  ) {}

  async search(input: SearchPlacesRequest) {
    const { page, limit } = input;
    const catalogQuery = Object.assign(new SearchPlacesRequest(), input, {
      status: PlaceStatus.ACTIVE,
    });
    const semantic = await this.searchIndex(catalogQuery);
    if (semantic) return semantic;

    const fallback = await this.places.findPage(catalogQuery);
    return Object.assign(
      PlaceMapper.toListResponse(fallback.items, page, limit, fallback.total),
      { searchMode: 'keyword' as const },
    );
  }

  private async searchIndex(
    input: SearchPlacesRequest & { status: PlaceStatus },
  ) {
    const { page, limit, search, city, categoryCode, sortBy, sortOrder } =
      input;
    const offset = (page - 1) * limit;
    if (!search || !/[\p{L}\p{N}]/u.test(search) || offset > 10000) return;

    const standardPlaceTypeMap: Record<
      string,
      'Attraction' | 'Restaurant' | 'Hotel'
    > = {
      ATTRACTION: 'Attraction',
      RESTAURANT: 'Restaurant',
      HOTEL: 'Hotel',
    };
    const placeType = categoryCode
      ? standardPlaceTypeMap[categoryCode]
      : undefined;
    const category =
      categoryCode && !placeType
        ? (await this.places.findCatalogOptions()).categories.find(
            (entry) => entry.code === categoryCode,
          )?.name
        : undefined;
    if (categoryCode && !placeType && !category) return;

    let result;
    try {
      result = await this.integration.searchPlaces({
        query: search,
        city,
        placeType,
        category,
        sortBy: input.relevance
          ? 'relevance'
          : sortBy === 'averageRating'
            ? 'rating'
            : 'name',
        sortOrder,
        offset,
        limit,
      });
    } catch (error) {
      if (!(error instanceof TravelAiException)) throw error;
      this.logger.warn({ code: error.code });
      return;
    }
    const validIds = result.ids.filter((id) => isUUID(id, '4'));
    const matches = validIds.length
      ? await this.places.findPage(
          Object.assign(new SearchPlacesRequest(), input, {
            page: 1,
            search: undefined,
          }),
          validIds,
        )
      : { items: [], total: 0 };
    const dropped = result.ids.length - matches.items.length;
    if (dropped > 0) {
      this.logger.warn(
        `Skipped ${dropped} AI place search hit(s) absent or inactive in the public catalog`,
      );
    }
    const adjustedTotal = Math.max(matches.items.length, result.total - dropped);
    const listResponse = PlaceMapper.toListResponse(
      matches.items,
      page,
      limit,
      adjustedTotal,
    );
    const reasonsById = result.reasonsById ?? {};
    const searchMode =
      result.usedSemanticRanking || result.ids.length === 0
        ? 'semantic'
        : 'keyword';
    return {
      data: listResponse.data.map((item) => ({
        ...item,
        aiReason: reasonsById[item.id]?.join(' · ') ?? null,
      })),
      meta: listResponse.meta,
      searchMode,
      inferredFilters: result.inferredFilters ?? null,
    };
  }
}
