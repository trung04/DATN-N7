import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, QueryFailedError, Repository, SelectQueryBuilder } from 'typeorm';
import { PlaceEntity, PlaceStatus, type PlaceOpeningHours } from '../entities/place.entity';
import {
  ExternalProviderConflictException,
  InvalidPlaceCatalogValueException,
} from '../exceptions/place.exceptions';
import type {
  CreatePlaceData,
  FindPlaceReviewsOptions,
  FindPlacesOptions,
  FindMapPlacesOptions,
  PlaceDetailsData,
  PlaceCatalogOptions,
  PlaceCatalogWriteData,
  PlacePage,
  PlaceReferencePriceData,
  PlaceRepository,
  PlaceReviewsPageData,
  PlaceSummaryData,
  MapPlacePointData,
  PlacePriceData,
} from '../interfaces/place.repository.interface';

interface PlaceCatalogRow {
  id: string;
  categories: Array<{ code: string; name: string }>;
  tags: string[];
  images: Array<{
    imageUrl: string;
    imageOrder: number;
    altText: string | null;
    attributionText: string | null;
  }>;
  referencePrices: PlaceReferencePriceData[];
}

@Injectable()
export class TypeOrmPlaceRepository implements PlaceRepository {
  constructor(
    @InjectRepository(PlaceEntity)
    private readonly repository: Repository<PlaceEntity>,
    private readonly dataSource: DataSource,
  ) {}

  findById(id: string): Promise<PlaceEntity | null> {
    return this.repository.findOneBy({ id });
  }

  async findImageObjectKey(placeId: string, imageId: string): Promise<string | null> {
    const rows = (await this.repository.query(
      `SELECT i.object_key
       FROM place_images pi
       JOIN places p ON p.id = pi.place_id AND p.deleted_at IS NULL
       JOIN images i ON i.id = pi.image_id AND i.deleted_at IS NULL
       WHERE pi.place_id = $1 AND pi.image_id = $2 AND pi.deleted_at IS NULL
         AND i.storage_provider = 'MINIO' AND i.object_key LIKE 'places/%'`,
      [placeId, imageId],
    )) as Array<{ object_key: string }>;
    return rows[0]?.object_key ?? null;
  }

  async findDetailsById(id: string): Promise<PlaceDetailsData | null> {
    const place = await this.findById(id);
    if (!place) return null;
    return this.toDetails(place, (await this.catalogRows([id])).get(id));
  }

  async findActiveDetailsByIds(ids: string[]): Promise<PlaceDetailsData[]> {
    const uniqueIds = Array.from(new Set(ids));
    if (!uniqueIds.length) return [];
    const places = await this.repository
      .createQueryBuilder('place')
      .where('place.id IN (:...ids)', { ids: uniqueIds })
      .andWhere('place.status = :status', { status: PlaceStatus.ACTIVE })
      .getMany();
    if (!places.length) return [];
    const catalog = await this.catalogRows(places.map((place) => place.id));
    return places.map((place) => this.toDetails(place, catalog.get(place.id)));
  }

  findByExternalProviderId(
    externalProviderId: string,
  ): Promise<PlaceEntity | null> {
    return this.repository.findOneBy({ externalProviderId });
  }

  async resolveAiPlaceIds(ids: string[]): Promise<Record<string, string>> {
    if (!ids.length) return {};
    const rows = (await this.repository.query(
      `SELECT id, provider_place_id FROM places
       WHERE deleted_at IS NULL AND status = 'ACTIVE'
       AND (id::text = ANY($1::text[]) OR
         (source_provider = 'AI_CATALOG' AND provider_place_id = ANY($1::text[])))`,
      [[...new Set(ids)].slice(0, 100)],
    )) as Array<{ id: string; provider_place_id: string | null }>;
    const result: Record<string, string> = {};
    for (const row of rows) {
      if (ids.includes(row.id)) result[row.id] = row.id;
      if (row.provider_place_id && ids.includes(row.provider_place_id)) {
        result[row.provider_place_id] = row.id;
      }
    }
    return result;
  }

  async findAllActiveIds(limit = 500, offset = 0): Promise<string[]> {
    const rows = (await this.repository.query(
      `SELECT id FROM places
       WHERE deleted_at IS NULL AND status = 'ACTIVE'
       ORDER BY id ASC
       LIMIT $1 OFFSET $2`,
      [limit, offset],
    )) as Array<{ id: string }>;
    return rows.map((row) => row.id);
  }

  private applyPlaceFilters(
    query: SelectQueryBuilder<PlaceEntity>,
    options: FindPlacesOptions,
  ): SelectQueryBuilder<PlaceEntity> {
    if (options.ids?.length) {
      query.andWhere('place.id IN (:...ids)', { ids: options.ids });
    }
    if (options.search) {
      const trimmedSearch = options.search.trim();
      if (trimmedSearch) {
        const searchPattern = `%${trimmedSearch.replace(/[\\%_]/g, '\\$&')}%`;
        const useTrigramFuzzy = trimmedSearch.length >= 3;
        const fuzzyClause = useTrigramFuzzy
          ? ` OR lower(public.immutable_unaccent_vi(:search)) <% lower(public.immutable_unaccent_vi("place"."name"))`
          : '';
        query.andWhere(
          `("place"."search_document" @@ websearch_to_tsquery('simple', :search)` +
            ` OR "place"."search_document" @@ websearch_to_tsquery('simple', public.immutable_unaccent_vi(:search))` +
            ` OR lower(public.immutable_unaccent_vi("place"."name")) LIKE lower(public.immutable_unaccent_vi(:searchPattern)) ESCAPE '\\'` +
            ` OR lower(public.immutable_unaccent_vi(coalesce("place"."city", ''))) LIKE lower(public.immutable_unaccent_vi(:searchPattern)) ESCAPE '\\'` +
            ` OR lower(public.immutable_unaccent_vi(coalesce("place"."address", ''))) LIKE lower(public.immutable_unaccent_vi(:searchPattern)) ESCAPE '\\'` +
            `${fuzzyClause})`,
          { search: trimmedSearch, searchPattern },
        );
      }
    }
    if (options.city) {
      query.andWhere('place.city = :city', { city: options.city });
    }
    if (
      options.categoryCode &&
      ['HOTEL', 'RESTAURANT', 'ATTRACTION'].includes(options.categoryCode)
    ) {
      query.andWhere(
        `(SELECT CASE
        WHEN bool_or(lower(category.name) ~ :hotelPattern) THEN 'HOTEL'
        WHEN bool_or(lower(category.name) ~ :restaurantPattern) THEN 'RESTAURANT'
        ELSE 'ATTRACTION' END
        FROM place_category_mappings mapping JOIN place_categories category
          ON category.id=mapping.place_category_id AND category.deleted_at IS NULL
        WHERE mapping.place_id=place.id AND mapping.deleted_at IS NULL) = :groupCode`,
        {
          groupCode: options.categoryCode,
          hotelPattern: '(hotel|resort|villa|motel|homestay|khách sạn)',
          restaurantPattern:
            '(restaurant|cafe|café|nhà hàng|ăn uống|quán ăn|quán cà phê)',
        },
      );
    } else if (options.categoryCode) {
      query.andWhere(
        `EXISTS (
          SELECT 1
          FROM place_category_mappings mapping
          INNER JOIN place_categories category
            ON category.id = mapping.place_category_id
           AND category.deleted_at IS NULL
          WHERE mapping.place_id = place.id
            AND mapping.deleted_at IS NULL
            AND category.code = :categoryCode
        )`,
        { categoryCode: options.categoryCode },
      );
    }
    if (options.status) {
      query.andWhere('place.status = :status', { status: options.status });
    }
    if (options.countryCode) {
      query.andWhere('place.countryCode = :countryCode', {
        countryCode: options.countryCode,
      });
    }
    if (options.provinceCode) {
      query.andWhere('place.provinceCode = :provinceCode', {
        provinceCode: options.provinceCode,
      });
    }
    if (options.minRating !== undefined) {
      query.andWhere('place.averageRating >= :minRating', {
        minRating: options.minRating,
      });
    }
    if (options.rankedIds) {
      query.andWhere('place.id = ANY(CAST(:rankedIds AS uuid[]))', {
        rankedIds: options.rankedIds,
      });
    }
    return query;
  }

  async findPage(options: FindPlacesOptions): Promise<PlacePage> {
    if (options.ids && options.ids.length === 0) {
      return { items: [], total: 0 };
    }

    const sortColumns: Record<FindPlacesOptions['sortBy'], string> = {
      name: 'place.name',
      averageRating: 'place.averageRating',
      status: 'place.status',
    };
    const offset = (options.page - 1) * options.limit;

    const countQb = this.applyPlaceFilters(
      this.repository.createQueryBuilder('place'),
      options,
    )
      .select('COUNT(*)::int', 'total')
      .getRawOne<{ total: number }>();

    const idQuery = this.applyPlaceFilters(
      this.repository.createQueryBuilder('place'),
      options,
    ).select('place.id', 'id');

    if (options.rankedIds) {
      idQuery.orderBy(
        'array_position(CAST(:rankedIds AS uuid[]), place.id)',
        'ASC',
      );
    } else {
      idQuery.orderBy(sortColumns[options.sortBy], options.sortOrder);
    }

    const idQb = idQuery
      .addOrderBy('place.id', 'ASC')
      .offset(offset)
      .limit(options.limit)
      .getRawMany<{ id: string }>();

    const [countRow, idRows] = await Promise.all([countQb, idQb]);
    const total = Number(countRow?.total ?? 0);
    if (!idRows.length) return { items: [], total };

    const ids = idRows.map((row) => row.id);
    const [places, catalog] = await Promise.all([
      this.repository.find({ where: { id: In(ids) } }),
      this.catalogRows(ids),
    ]);
    const byId = new Map(places.map((place) => [place.id, place]));
    return {
      items: ids
        .map((id) => byId.get(id))
        .filter((place): place is PlaceEntity => Boolean(place))
        .map((place) => this.toSummary(place, catalog.get(place.id))),
      total,
    };
  }

  async findSimilarPlaces(
    placeId: string,
    limit: number,
  ): Promise<PlaceSummaryData[]> {
    const rows = (await this.repository.query(
      `
        WITH target AS (
          SELECT id, city
          FROM places
          WHERE id = $1 AND deleted_at IS NULL
        ),
        target_topics AS (
          SELECT topic_id
          FROM place_topics
          WHERE place_id = $1 AND deleted_at IS NULL
        ),
        target_categories AS (
          SELECT place_category_id
          FROM place_category_mappings
          WHERE place_id = $1 AND deleted_at IS NULL
        )
        SELECT p.id
        FROM places p
        CROSS JOIN target t
        WHERE p.deleted_at IS NULL
          AND p.status = 'ACTIVE'
          AND p.id <> t.id
        ORDER BY
          (
            COALESCE((
              SELECT count(*)::int * 3
              FROM place_topics pt
              INNER JOIN target_topics tt ON tt.topic_id = pt.topic_id
              WHERE pt.place_id = p.id AND pt.deleted_at IS NULL
            ), 0)
            + COALESCE((
              SELECT count(*)::int * 2
              FROM place_category_mappings pcm
              INNER JOIN target_categories tc ON tc.place_category_id = pcm.place_category_id
              WHERE pcm.place_id = p.id AND pcm.deleted_at IS NULL
            ), 0)
            + CASE
                WHEN t.city IS NOT NULL AND p.city IS NOT NULL AND p.city = t.city THEN 2
                ELSE 0
              END
          ) DESC,
          p.average_rating DESC NULLS LAST,
          p.review_count DESC,
          p.id ASC
        LIMIT $2
      `,
      [placeId, limit],
    )) as Array<{ id: string }>;

    const ids = rows.map((row) => row.id);
    if (!ids.length) return [];

    const places = await this.repository
      .createQueryBuilder('place')
      .where('place.id IN (:...ids)', { ids })
      .getMany();
    const byId = new Map(places.map((place) => [place.id, place]));
    const ordered = ids
      .map((id) => byId.get(id))
      .filter((place): place is PlaceEntity => Boolean(place));
    const catalog = await this.catalogRows(ordered.map((place) => place.id));
    return ordered.map((place) => this.toSummary(place, catalog.get(place.id)));
  }

  async findPlaceReviews(
    placeId: string,
    options: FindPlaceReviewsOptions,
  ): Promise<PlaceReviewsPageData> {
    const offset = (options.page - 1) * options.limit;
    const hasRating = options.rating !== undefined;
    const filterParams: unknown[] = hasRating
      ? [placeId, options.rating, options.limit, offset]
      : [placeId, options.limit, offset];
    const ratingClause = hasRating ? 'AND ROUND(pr.rating) = $2' : '';
    const limitParam = hasRating ? '$3' : '$2';
    const offsetParam = hasRating ? '$4' : '$3';

    const [summaryRows, countRows, itemRows] = (await Promise.all([
      this.repository.query(
        `
          SELECT
            COUNT(*)::int AS "totalCount",
            COALESCE(ROUND(AVG(pr.rating)::numeric, 2), 0)::float8 AS "averageRating",
            COUNT(*) FILTER (WHERE ROUND(pr.rating) = 1)::int AS "star1",
            COUNT(*) FILTER (WHERE ROUND(pr.rating) = 2)::int AS "star2",
            COUNT(*) FILTER (WHERE ROUND(pr.rating) = 3)::int AS "star3",
            COUNT(*) FILTER (WHERE ROUND(pr.rating) = 4)::int AS "star4",
            COUNT(*) FILTER (WHERE ROUND(pr.rating) = 5)::int AS "star5"
          FROM places_review pr
          WHERE pr.place_id = $1
            AND pr.deleted_at IS NULL
            AND pr.status = 'VISIBLE'
        `,
        [placeId],
      ),
      this.repository.query(
        `
          SELECT COUNT(*)::int AS total
          FROM places_review pr
          WHERE pr.place_id = $1
            AND pr.deleted_at IS NULL
            AND pr.status = 'VISIBLE'
            ${ratingClause}
        `,
        hasRating ? [placeId, options.rating] : [placeId],
      ),
      this.repository.query(
        `
          SELECT
            pr.id,
            pr.place_id AS "placeId",
            pr.user_id AS "userId",
            COALESCE(NULLIF(btrim(u.display_name), ''), NULLIF(btrim(u.username), '')) AS "resolvedAuthorName",
            pr.rating::float8 AS rating,
            pr.content,
            pr.occurred_at AS "occurredAt"
          FROM places_review pr
          LEFT JOIN users u
            ON u.id = pr.user_id
           AND u.deleted_at IS NULL
          WHERE pr.place_id = $1
            AND pr.deleted_at IS NULL
            AND pr.status = 'VISIBLE'
            ${ratingClause}
          ORDER BY pr.occurred_at DESC, pr.id DESC
          LIMIT ${limitParam} OFFSET ${offsetParam}
        `,
        filterParams,
      ),
    ])) as [
      Array<{
        totalCount: number;
        averageRating: number;
        star1: number;
        star2: number;
        star3: number;
        star4: number;
        star5: number;
      }>,
      Array<{ total: number }>,
      Array<{
        id: string;
        placeId: string;
        userId: string | null;
        resolvedAuthorName: string | null;
        rating: number;
        content: string;
        occurredAt: Date | string;
      }>,
    ];

    const summaryRow = summaryRows[0];
    return {
      items: itemRows.map((row) => {
        const isAnonymous = !row.userId || !row.resolvedAuthorName;
        return {
          id: row.id,
          placeId: row.placeId,
          userId: row.userId,
          authorName: isAnonymous ? 'Anonymous' : row.resolvedAuthorName!,
          isAnonymous,
          rating: Number(row.rating),
          content: row.content,
          occurredAt:
            row.occurredAt instanceof Date
              ? row.occurredAt
              : new Date(row.occurredAt),
        };
      }),
      total: countRows[0]?.total ?? 0,
      summary: {
        averageRating: Number(summaryRow?.averageRating ?? 0),
        totalCount: summaryRow?.totalCount ?? 0,
        distribution: {
          1: summaryRow?.star1 ?? 0,
          2: summaryRow?.star2 ?? 0,
          3: summaryRow?.star3 ?? 0,
          4: summaryRow?.star4 ?? 0,
          5: summaryRow?.star5 ?? 0,
        },
      },
    };
  }

  async findMapPoints(
    options: FindMapPlacesOptions,
  ): Promise<MapPlacePointData[]> {
    const cardColumns = options.includeCardDetails
      ? `,
          place.address,
          place.city,
          place.description,
          place.average_rating AS "averageRating",
          place.review_count AS "reviewCount",
          place.estimated_visit_duration_minutes AS "estimatedVisitDurationMinutes",
          place.opening_times AS "openingHours",
          primary_image."primaryImageUrl",
          reference_price.price`
      : '';
    const cardJoins = options.includeCardDetails
      ? `
        LEFT JOIN LATERAL (
          SELECT CASE
            WHEN image.storage_provider = 'MINIO' AND image.object_key LIKE 'places/%'
            THEN '/api/v1/places/' || place.id || '/images/' || image.id || '/file'
            ELSE image.image_url
          END AS "primaryImageUrl"
          FROM place_images place_image
          INNER JOIN images image
            ON image.id = place_image.image_id AND image.deleted_at IS NULL
          WHERE place_image.place_id = place.id AND place_image.deleted_at IS NULL
          ORDER BY place_image.image_order, place_image.id
          LIMIT 1
        ) primary_image ON TRUE
        LEFT JOIN LATERAL (
          SELECT jsonb_build_object(
            'isFree', candidate.min_price = 0 AND candidate.max_price = 0,
            'minPrice', candidate.min_price,
            'maxPrice', candidate.max_price,
            'currency', candidate.currency,
            'pricingUnit', candidate.pricing_unit,
            'description', candidate.description
          ) AS price
          FROM reference_prices candidate
          WHERE candidate.place_id = place.id
            AND candidate.deleted_at IS NULL
            AND (candidate.valid_from IS NULL OR candidate.valid_from <= CURRENT_DATE)
            AND (candidate.valid_until IS NULL OR candidate.valid_until >= CURRENT_DATE)
          ORDER BY CASE WHEN candidate.cost_type = 'ADMISSION' THEN 0 ELSE 1 END,
                   candidate.valid_from DESC NULLS LAST,
                   candidate.id
          LIMIT 1
        ) reference_price ON TRUE`
      : '';
    const rows = (await this.repository.query(
      `
        SELECT
          place.id,
          place.name,
          category.code AS "categoryCode",
          category.name AS "categoryName",
          place.latitude,
          place.longitude
          ${cardColumns}
        FROM places place
        LEFT JOIN LATERAL (
          SELECT candidate.code, candidate.name
          FROM place_category_mappings mapping
          INNER JOIN place_categories candidate
            ON candidate.id = mapping.place_category_id
           AND candidate.deleted_at IS NULL
          WHERE mapping.place_id = place.id
            AND mapping.deleted_at IS NULL
          ORDER BY mapping.created_at, candidate.code
          LIMIT 1
        ) category ON TRUE
        ${cardJoins}
        WHERE place.deleted_at IS NULL
          AND place.status = 'ACTIVE'
          AND place.location IS NOT NULL
          AND ST_Intersects(
            place.location,
            ST_MakeEnvelope($1, $2, $3, $4, 4326)::geography
          )
          AND (
            cardinality($5::varchar[]) = 0
            OR EXISTS (
              SELECT 1
              FROM place_category_mappings selected_mapping
              INNER JOIN place_categories selected_category
                ON selected_category.id = selected_mapping.place_category_id
               AND selected_category.deleted_at IS NULL
              WHERE selected_mapping.place_id = place.id
                AND selected_mapping.deleted_at IS NULL
                AND selected_category.code = ANY($5::varchar[])
            )
          )
        ORDER BY place.average_rating DESC NULLS LAST,
                 place.review_count DESC,
                 place.id ASC
        LIMIT $6
      `,
      [
        options.west,
        options.south,
        options.east,
        options.north,
        options.categoryCodes,
        options.limit,
      ],
    )) as Array<{
      id: string;
      name: string;
      categoryCode: string | null;
      categoryName: string | null;
      latitude: string | number;
      longitude: string | number;
      address?: string | null;
      city?: string | null;
      description?: string | null;
      averageRating?: string | number;
      reviewCount?: number;
      estimatedVisitDurationMinutes?: number | null;
      primaryImageUrl?: string | null;
      openingHours?: PlaceOpeningHours | null;
      price?: (PlacePriceData & { isFree: boolean }) | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      categoryCode: row.categoryCode,
      categoryName: row.categoryName,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      ...(options.includeCardDetails
        ? {
            address: row.address ?? null,
            city: row.city ?? null,
            description: row.description ?? null,
            averageRating: Number(row.averageRating ?? 0),
            reviewCount: row.reviewCount ?? 0,
            estimatedVisitDurationMinutes: row.estimatedVisitDurationMinutes ?? null,
            primaryImageUrl: row.primaryImageUrl ?? null,
            openingHours: row.openingHours ?? null,
            price: row.price ?? null,
          }
        : {}),
    }));
  }

  async findCatalogOptions(): Promise<PlaceCatalogOptions> {
    const [cityRows, categories, topics] = (await Promise.all([
      this.repository.query(
        `SELECT city, COUNT(*)::int AS count FROM places
         WHERE deleted_at IS NULL AND status = 'ACTIVE'
           AND city IS NOT NULL AND btrim(city) <> ''
         GROUP BY city
         ORDER BY city`,
      ),
      this.repository.query(
        `SELECT code, name FROM place_categories WHERE deleted_at IS NULL ORDER BY name`,
      ),
      this.repository.query(
        `SELECT code, name FROM topics WHERE deleted_at IS NULL ORDER BY name`,
      ),
    ])) as [Array<{ city: string; count: number }>, PlaceCatalogOptions['categories'], PlaceCatalogOptions['topics']];
    return {
      cities: cityRows.map((row) => row.city),
      cityCounts: Object.fromEntries(
        cityRows.map((row) => [row.city, Number(row.count)]),
      ),
      categories,
      topics,
    };
  }

  async findPreferenceOptions(): Promise<PlaceCatalogOptions> {
    const [categories, topics] = (await Promise.all([
      this.repository.query(`
        SELECT DISTINCT category.code, category.name
        FROM place_categories category
        INNER JOIN place_category_mappings mapping
          ON mapping.place_category_id = category.id AND mapping.deleted_at IS NULL
        INNER JOIN places place
          ON place.id = mapping.place_id
          AND place.deleted_at IS NULL
          AND place.status = 'ACTIVE'
        WHERE category.deleted_at IS NULL
        ORDER BY category.name
      `),
      this.repository.query(`
        SELECT DISTINCT topic.code, topic.name
        FROM topics topic
        INNER JOIN place_topics mapping
          ON mapping.topic_id = topic.id AND mapping.deleted_at IS NULL
        INNER JOIN places place
          ON place.id = mapping.place_id
          AND place.deleted_at IS NULL
          AND place.status = 'ACTIVE'
        WHERE topic.deleted_at IS NULL
        ORDER BY topic.name
      `),
    ])) as [PlaceCatalogOptions['categories'], PlaceCatalogOptions['topics']];
    return { cities: [], categories, topics };
  }

  async create(data: CreatePlaceData, catalog: PlaceCatalogWriteData): Promise<PlaceEntity> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const place = await manager.getRepository(PlaceEntity).save(
          manager.getRepository(PlaceEntity).create(data),
        );
        await this.syncCatalog(manager, place.id, catalog);
        return place;
      });
    } catch (error) {
      this.rethrowProviderConflict(error);
    }
  }

  async save(place: PlaceEntity, catalog: PlaceCatalogWriteData): Promise<PlaceEntity> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const saved = await manager.getRepository(PlaceEntity).save(place);
        await this.syncCatalog(manager, saved.id, catalog);
        return saved;
      });
    } catch (error) {
      this.rethrowProviderConflict(error);
    }
  }

  async delete(place: PlaceEntity): Promise<void> {
    await this.repository.softRemove(place);
  }

  private async syncCatalog(
    manager: import('typeorm').EntityManager,
    placeId: string,
    catalog: PlaceCatalogWriteData,
  ): Promise<void> {
    if (catalog.categoryCodes !== undefined) {
      await manager.query(
        `UPDATE place_category_mappings SET deleted_at = now(), updated_at = now()
         WHERE place_id = $1 AND deleted_at IS NULL`,
        [placeId],
      );
      const categories = [...new Set(catalog.categoryCodes)];
      if (categories.length) {
        const rows = (await manager.query(
          `SELECT id, code FROM place_categories
           WHERE code = ANY($1::varchar[]) AND deleted_at IS NULL`,
          [categories],
        )) as Array<{ id: string; code: string }>;
        const found = new Set(rows.map((row) => row.code));
        const unknown = categories.filter((code) => !found.has(code));
        if (unknown.length) throw new InvalidPlaceCatalogValueException('category', unknown);
        for (const category of rows) {
          await manager.query(
            `INSERT INTO place_category_mappings (place_id, place_category_id)
             VALUES ($1, $2)`,
            [placeId, category.id],
          );
        }
      }
    }

    if (catalog.topicCodes !== undefined) {
      await manager.query(
        `UPDATE place_topics SET deleted_at = now(), updated_at = now()
         WHERE place_id = $1 AND deleted_at IS NULL`,
        [placeId],
      );
      const topics = [...new Set(catalog.topicCodes)];
      if (topics.length) {
        const rows = (await manager.query(
          `SELECT id, code FROM topics
           WHERE code = ANY($1::varchar[]) AND deleted_at IS NULL`,
          [topics],
        )) as Array<{ id: string; code: string }>;
        const found = new Set(rows.map((row) => row.code));
        const unknown = topics.filter((code) => !found.has(code));
        if (unknown.length) throw new InvalidPlaceCatalogValueException('topic', unknown);
        for (const topic of rows) {
          await manager.query(
            `INSERT INTO place_topics (place_id, topic_id) VALUES ($1, $2)`,
            [placeId, topic.id],
          );
        }
      }
    }

    if (catalog.uploadedImage || catalog.imageUrl !== undefined) {
      await manager.query(
        `UPDATE place_images SET deleted_at = now(), updated_at = now()
         WHERE place_id = $1 AND deleted_at IS NULL`,
        [placeId],
      );
      if (catalog.uploadedImage) {
        const { objectKey, byteSize, width, height } = catalog.uploadedImage;
        await manager.query(
          `WITH uploaded AS (
             INSERT INTO images (storage_provider, object_key, content_type,
                                 byte_size, width, height, alt_text, source_provider)
             VALUES ('MINIO', $2, 'image/webp', $3, $4, $5, $6, 'ADMIN')
             RETURNING id
           )
           INSERT INTO place_images (place_id, image_id, image_order)
           SELECT $1, id, 1 FROM uploaded`,
          [placeId, objectKey, byteSize, width, height, catalog.imageAltText ?? null],
        );
      } else if (catalog.imageUrl) {
        const images = (await manager.query(
          `SELECT id FROM images
           WHERE image_url = $1 AND deleted_at IS NULL LIMIT 1`,
          [catalog.imageUrl],
        )) as Array<{ id: string }>;
        let imageId = images[0]?.id;
        if (!imageId) {
          const inserted = (await manager.query(
            `INSERT INTO images (storage_provider, object_key, image_url, alt_text,
                                 source_provider, source_url, attribution_text,
                                 created_at, updated_at)
             VALUES ('EXTERNAL', NULL, $1, $2, $3, $1, NULL, now(), now())
             RETURNING id`,
            [catalog.imageUrl, catalog.imageAltText ?? null,
              catalog.imageUrl.startsWith('/images/') ? 'APP_ASSET' : 'EXTERNAL_URL'],
          )) as Array<{ id: string }>;
          imageId = inserted[0].id;
        } else if (catalog.imageAltText !== undefined) {
          await manager.query(
            `UPDATE images SET alt_text = $2, updated_at = now() WHERE id = $1`,
            [imageId, catalog.imageAltText],
          );
        }
        await manager.query(
          `INSERT INTO place_images (place_id, image_id, image_order)
           VALUES ($1, $2, 1)`,
          [placeId, imageId],
        );
      }
    } else if (catalog.imageAltText !== undefined) {
      await manager.query(
        `UPDATE images SET alt_text = $2, updated_at = now()
         WHERE id = (SELECT image_id FROM place_images
                     WHERE place_id = $1 AND deleted_at IS NULL
                     ORDER BY image_order, id LIMIT 1)`,
        [placeId, catalog.imageAltText],
      );
    }

    if (catalog.referencePrice !== undefined) {
      await manager.query(
        `UPDATE reference_prices SET deleted_at = now(), updated_at = now()
         WHERE place_id = $1 AND deleted_at IS NULL`,
        [placeId],
      );
      if (catalog.referencePrice) {
        const price = catalog.referencePrice;
        await manager.query(
          `INSERT INTO reference_prices (place_id, cost_type, min_price, max_price,
             currency, pricing_unit, description, price_source, created_at, updated_at)
           VALUES ($1, 'ADMISSION', $2, $3, $4, $5, $6, 'ADMIN', now(), now())`,
          [placeId, price.minPrice, price.maxPrice, price.currency,
            price.pricingUnit, price.description ?? null],
        );
      }
    }
  }

  private rethrowProviderConflict(error: unknown): never {
    if (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string }).code === '23505'
    ) {
      throw new ExternalProviderConflictException();
    }
    throw error;
  }

  private async catalogRows(
    placeIds: string[],
  ): Promise<Map<string, PlaceCatalogRow>> {
    if (!placeIds.length) return new Map();
    const rows = (await this.repository.query(
      `
        SELECT
          p.id,
          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object('code', c.code, 'name', c.name)
              ORDER BY m.created_at, c.code
            )
            FROM place_category_mappings m
            JOIN place_categories c ON c.id = m.place_category_id
            WHERE m.place_id = p.id
              AND m.deleted_at IS NULL
              AND c.deleted_at IS NULL
          ), '[]'::jsonb) AS categories,
          COALESCE((
            SELECT jsonb_agg(t.name ORDER BY pt.created_at, t.code)
            FROM place_topics pt
            JOIN topics t ON t.id = pt.topic_id
            WHERE pt.place_id = p.id
              AND pt.deleted_at IS NULL
              AND t.deleted_at IS NULL
          ), '[]'::jsonb) AS tags,
          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'imageUrl', CASE
                  WHEN i.storage_provider = 'MINIO' AND i.object_key LIKE 'places/%'
                  THEN '/api/v1/places/' || p.id || '/images/' || i.id || '/file'
                  ELSE i.image_url
                END,
                'imageOrder', pi.image_order,
                'altText', i.alt_text,
                'attributionText', i.attribution_text
              ) ORDER BY pi.image_order, pi.id
            )
            FROM place_images pi
            JOIN images i ON i.id = pi.image_id
            WHERE pi.place_id = p.id
              AND pi.deleted_at IS NULL
              AND i.deleted_at IS NULL
          ), '[]'::jsonb) AS images,
          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', rp.id,
                'costType', rp.cost_type,
                'minPrice', rp.min_price::float8,
                'maxPrice', rp.max_price::float8,
                'currency', btrim(rp.currency),
                'pricingUnit', rp.pricing_unit,
                'description', rp.description,
                'priceSource', rp.price_source,
                'validFrom', to_char(rp.valid_from, 'YYYY-MM-DD'),
                'validUntil', to_char(rp.valid_until, 'YYYY-MM-DD')
              )
              ORDER BY
                CASE WHEN rp.cost_type = 'ADMISSION' THEN 0 ELSE 1 END,
                rp.valid_from DESC NULLS LAST,
                rp.id
            )
            FROM reference_prices rp
            WHERE rp.place_id = p.id
              AND rp.deleted_at IS NULL
              AND (rp.valid_from IS NULL OR rp.valid_from <= CURRENT_DATE)
              AND (rp.valid_until IS NULL OR rp.valid_until >= CURRENT_DATE)
          ), '[]'::jsonb) AS "referencePrices"
        FROM places p
        WHERE p.id = ANY($1::uuid[])
      `,
      [placeIds],
    )) as PlaceCatalogRow[];
    return new Map(rows.map((row) => [row.id, row]));
  }

  private toSummary(
    place: PlaceEntity,
    catalog?: PlaceCatalogRow,
  ): PlaceSummaryData {
    const primaryPrice = catalog?.referencePrices?.[0] ?? null;
    return {
      place,
      category: catalog?.categories[0]?.code ?? null,
      categories: catalog?.categories ?? [],
      tags: catalog?.tags ?? [],
      primaryImageUrl: catalog?.images[0]?.imageUrl ?? null,
      price: primaryPrice
        ? {
            minPrice: primaryPrice.minPrice,
            maxPrice: primaryPrice.maxPrice,
            currency: primaryPrice.currency,
            pricingUnit: primaryPrice.pricingUnit,
            description: primaryPrice.description,
          }
        : null,
    };
  }

  private toDetails(
    place: PlaceEntity,
    catalog?: PlaceCatalogRow,
  ): PlaceDetailsData {
    return {
      ...this.toSummary(place, catalog),
      categories: catalog?.categories ?? [],
      tags: catalog?.tags ?? [],
      images: catalog?.images ?? [],
      referencePrices: catalog?.referencePrices ?? [],
    };
  }
}
