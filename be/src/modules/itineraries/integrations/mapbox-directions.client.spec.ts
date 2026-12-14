import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PlatformSettingsService } from '../../platform-settings/platform-settings.service';
import { MapboxDirectionsClient } from './mapbox-directions.client';

const sampleStops = [
  { stopOrder: 1, latitude: 16.059, longitude: 108.245 },
  { stopOrder: 2, latitude: 16.061, longitude: 108.227 },
];

function mockOkDirectionsResponse(): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      code: 'Ok',
      routes: [
        {
          distance: 5400,
          duration: 870,
          legs: [{ distance: 5400, duration: 870 }],
          geometry: {
            type: 'LineString',
            coordinates: [
              [108.245, 16.059],
              [108.227, 16.061],
            ],
          },
        },
      ],
    }),
  } as unknown as Response;
}

describe('MapboxDirectionsClient token resolution', () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(mockOkDirectionsResponse());
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('prefers PlatformSettingsService publicMapToken over env fallback tokens', async () => {
    const config = new ConfigService({
      MAPBOX_ACCESS_TOKEN: 'pk.env-access-token',
      VITE_MAPBOX_ACCESS_TOKEN: 'pk.env-vite-token',
    });
    const settings = {
      publicMapToken: jest.fn(() => 'pk.platform-settings-token'),
    } as unknown as PlatformSettingsService;

    const client = new MapboxDirectionsClient(config, settings);
    const result = await client.getRoute('driving', sampleStops);

    expect(result.totalDistanceKm).toBe(5.4);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = fetchSpy.mock.calls[0]?.[0] as URL;
    expect(calledUrl.searchParams.get('access_token')).toBe(
      'pk.platform-settings-token',
    );
  });

  it('reflects rotated PlatformSettingsService token on subsequent calls', async () => {
    let activeToken: string | null = 'pk.initial-platform-token';
    const settings = {
      publicMapToken: jest.fn(() => activeToken),
    } as unknown as PlatformSettingsService;
    const client = new MapboxDirectionsClient(new ConfigService({}), settings);

    await client.getRoute('driving', sampleStops);
    activeToken = 'pk.rotated-platform-token';
    await client.getRoute('driving', sampleStops);

    const firstUrl = fetchSpy.mock.calls[0]?.[0] as URL;
    const secondUrl = fetchSpy.mock.calls[1]?.[0] as URL;
    expect(firstUrl.searchParams.get('access_token')).toBe(
      'pk.initial-platform-token',
    );
    expect(secondUrl.searchParams.get('access_token')).toBe(
      'pk.rotated-platform-token',
    );
  });

  it('falls back to MAPBOX_ACCESS_TOKEN env when PlatformSettingsService returns empty', async () => {
    const config = new ConfigService({
      MAPBOX_ACCESS_TOKEN: 'pk.env-access-token',
      VITE_MAPBOX_ACCESS_TOKEN: 'pk.env-vite-token',
    });
    const settings = {
      publicMapToken: jest.fn(() => '   '),
    } as unknown as PlatformSettingsService;

    const client = new MapboxDirectionsClient(config, settings);
    await client.getRoute('driving', sampleStops);

    const calledUrl = fetchSpy.mock.calls[0]?.[0] as URL;
    expect(calledUrl.searchParams.get('access_token')).toBe(
      'pk.env-access-token',
    );
  });

  it('falls back to MAPBOX_PUBLIC_TOKEN and VITE_MAPBOX_ACCESS_TOKEN env when PlatformSettingsService is absent', async () => {
    const publicClient = new MapboxDirectionsClient(
      new ConfigService({
        MAPBOX_PUBLIC_TOKEN: 'pk.env-public-token',
        MAPBOX_ACCESS_TOKEN: 'pk.env-access-token',
      }),
    );
    await publicClient.getRoute('driving', sampleStops);

    const viteClient = new MapboxDirectionsClient(
      new ConfigService({
        VITE_MAPBOX_ACCESS_TOKEN: 'pk.env-vite-token',
      }),
    );
    await viteClient.getRoute('driving', sampleStops);

    const firstUrl = fetchSpy.mock.calls[0]?.[0] as URL;
    const secondUrl = fetchSpy.mock.calls[1]?.[0] as URL;
    expect(firstUrl.searchParams.get('access_token')).toBe(
      'pk.env-public-token',
    );
    expect(secondUrl.searchParams.get('access_token')).toBe(
      'pk.env-vite-token',
    );
  });

  it('throws ServiceUnavailableException when no token is configured anywhere', async () => {
    const settings = {
      publicMapToken: jest.fn(() => null),
    } as unknown as PlatformSettingsService;
    const client = new MapboxDirectionsClient(new ConfigService({}), settings);

    await expect(client.getRoute('driving', sampleStops)).rejects.toThrow(
      new ServiceUnavailableException(
        'Dịch vụ tính đường đi (Mapbox) chưa được cấu hình trên máy chủ.',
      ),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
