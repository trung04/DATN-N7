import { readPlaceSearch } from './travel-ai.contract';
import type { PlaceSearchInput } from '../../../interfaces/travel-ai.integration';

describe('Cloud Top-N search contract', () => {
  const input = { limit: 1, offset: 0 } as PlaceSearchInput;
  const fixture = (retrieval: string) => ({
    retrieval,
    limit: 1,
    offset: 0,
    total: 1,
    results: [{ place_id: 'place-1', semantic_score: 0.8 }],
  });

  it.each(['local_exact_bge_bm25_rrf', 'qdrant_bge_bm25_rrf'])(
    'accepts verified retrieval mode %s',
    (mode) => {
      expect(readPlaceSearch(fixture(mode), input).ids).toEqual(['place-1']);
    },
  );

  it('rejects unknown retrieval modes', () => {
    expect(() => readPlaceSearch(fixture('unverified'), input)).toThrow();
  });

  it('keeps pagination validation for cloud results', () => {
    expect(() =>
      readPlaceSearch({ ...fixture('qdrant_bge_bm25_rrf'), offset: 1 }, input),
    ).toThrow();
  });
});
