import { DataSource, Repository } from 'typeorm';
import { PlaceEntity, PlaceStatus } from '../entities/place.entity';
import { TypeOrmPlaceRepository } from './typeorm-place.repository';

function createQueryBuilderMock(rawOne: unknown, rawMany: unknown[] = []) {
  const calls: Array<{ sql: string; params?: Record<string, unknown> }> = [];
  const qb = {
    andWhere: jest.fn((sql: string, params?: Record<string, unknown>) => {
      calls.push({ sql, params });
      return qb;
    }),
    select: jest.fn(() => qb),
    orderBy: jest.fn(() => qb),
    addOrderBy: jest.fn(() => qb),
    offset: jest.fn(() => qb),
    limit: jest.fn(() => qb),
    getRawOne: jest.fn().mockResolvedValue(rawOne),
    getRawMany: jest.fn().mockResolvedValue(rawMany),
  };
  return { qb, calls };
}

describe('TypeOrmPlaceRepository search filters (FTS + pg_trgm)', () => {
  it('applies hybrid FTS, unaccent LIKE, and word_similarity (<%) for queries >= 3 chars', async () => {
    const countMock = createQueryBuilderMock({ total: 0 });
    const idMock = createQueryBuilderMock(null, []);
    const repository = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValueOnce(countMock.qb)
        .mockReturnValueOnce(idMock.qb),
      find: jest.fn(),
      query: jest.fn(),
    } as unknown as Repository<PlaceEntity>;
    const repo = new TypeOrmPlaceRepository(repository, {} as DataSource);

    await repo.findPage({
      page: 1,
      limit: 10,
      sortBy: 'averageRating',
      sortOrder: 'DESC',
      status: PlaceStatus.ACTIVE,
      search: '  da nan%  ',
    });

    const searchCall = countMock.calls.find((call) =>
      call.sql.includes('search_document'),
    );
    expect(searchCall).toBeDefined();
    expect(searchCall?.sql).toContain('immutable_unaccent_vi');
    expect(searchCall?.sql).toContain('<%');
    expect(searchCall?.sql).toContain(`ESCAPE '\\'`);
    expect(searchCall?.params).toEqual({
      search: 'da nan%',
      searchPattern: '%da nan\\%%',
    });
  });

  it('omits pg_trgm fuzzy (<%) operator for very short queries (< 3 chars)', async () => {
    const countMock = createQueryBuilderMock({ total: 0 });
    const idMock = createQueryBuilderMock(null, []);
    const repository = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValueOnce(countMock.qb)
        .mockReturnValueOnce(idMock.qb),
      find: jest.fn(),
      query: jest.fn(),
    } as unknown as Repository<PlaceEntity>;
    const repo = new TypeOrmPlaceRepository(repository, {} as DataSource);

    await repo.findPage({
      page: 1,
      limit: 10,
      sortBy: 'averageRating',
      sortOrder: 'DESC',
      status: PlaceStatus.ACTIVE,
      search: 'da',
    });

    const searchCall = countMock.calls.find((call) =>
      call.sql.includes('search_document'),
    );
    expect(searchCall).toBeDefined();
    expect(searchCall?.sql).toContain('LIKE');
    expect(searchCall?.sql).not.toContain('<%');
    expect(searchCall?.params).toEqual({
      search: 'da',
      searchPattern: '%da%',
    });
  });
});
