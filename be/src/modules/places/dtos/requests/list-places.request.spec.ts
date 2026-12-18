import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListPlacesRequest } from './list-places.request';

describe('ListPlacesRequest discovery filters', () => {
  it('normalizes city and category filters', async () => {
    const request = plainToInstance(ListPlacesRequest, {
      city: ' Đà Nẵng ',
      categoryCode: 'attraction',
    });

    await expect(validate(request)).resolves.toEqual([]);
    expect(request.city).toBe('Đà Nẵng');
    expect(request.categoryCode).toBe('ATTRACTION');
  });

  it('rejects an invalid category code', async () => {
    const request = plainToInstance(ListPlacesRequest, {
      categoryCode: 'restaurant!',
    });

    await expect(validate(request)).resolves.not.toEqual([]);
  });

  it('splits comma-separated UUIDs in ids filter and rejects invalid entries', async () => {
    const validId = '11111111-1111-4111-8111-111111111111';
    const request = plainToInstance(ListPlacesRequest, {
      ids: `${validId}, 22222222-2222-4222-8222-222222222222`,
    });
    await expect(validate(request)).resolves.toEqual([]);
    expect(request.ids).toEqual([validId, '22222222-2222-4222-8222-222222222222']);

    const invalid = plainToInstance(ListPlacesRequest, { ids: 'not-a-uuid' });
    await expect(validate(invalid)).resolves.not.toEqual([]);
  });
});
