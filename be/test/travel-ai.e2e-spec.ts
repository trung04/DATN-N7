import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter';
import { configureHttpApplication } from '../src/common/http/configure-http-application';
import { InvalidSessionException } from '../src/modules/auth/exceptions/auth.exceptions';
import { AccessSessionGuard } from '../src/modules/auth/guards/access-session.guard';
import { AuthService } from '../src/modules/auth/services/auth.service';
import { RolesGuard } from '../src/modules/authorization/guards/roles.guard';
import { HotelsService } from '../src/modules/hotels/services/hotels.service';
import { PlaceStatus } from '../src/modules/places/entities/place.entity';
import { PlacesService } from '../src/modules/places/services/places.service';
import { TravelAiController } from '../src/modules/travel-ai/controllers/travel-ai.controller';
import { FastApiTravelAiClient } from '../src/modules/travel-ai/integrations/ai/fastapi-travel-ai.client';
import { TRAVEL_AI } from '../src/modules/travel-ai/interfaces/travel-ai.integration';
import { TravelAiService } from '../src/modules/travel-ai/services/travel-ai.service';
import { PlaceSearchService } from '../src/modules/travel-ai/services/place-search.service';
import { UserRole } from '../src/modules/users/entities/user.entity';
import { TravelPreferencesService } from '../src/modules/users/services/travel-preferences.service';

const userId = '10000000-0000-4000-8000-000000000001';
const placeId = '30000000-0000-4000-8000-000000000002';
const draftId = '40000000-0000-4000-8000-000000000003';
const cookie = 'login_access=travel-ai-tourist-fixture';
const serviceKey = 'loopback-ai-test-key';
const date = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
const planInput = {
  city: 'Đà Nẵng',
  startDate: date,
  endDate: date,
  adults: 2,
  children: 0,
  budget: 3000000,
  interests: ['Biển'],
  style: 'Cân bằng',
  note: 'Ưu tiên buổi sáng',
};

function reply(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

describe('Travel AI facade (local HTTP upstream)', () => {
  let app: INestApplication;
  let timeout = 3000;
  let upstreamStatus = 200;
  let invalidPreview = false;
  let stall = false;
  const outbound: Array<{
    url: string | undefined;
    key: string | undefined;
    body: unknown;
  }> = [];
  const preferences = jest.fn().mockResolvedValue({
    categories: [{ code: 'NATURE', name: 'Thiên nhiên' }],
    topics: [{ code: 'BEACH', name: 'Biển' }],
  });
  const findPlaces = jest.fn();
  const searchInput = {
    page: 2,
    limit: 1,
    search: 'nơi ngắm hoàng hôn',
    city: 'Đà Nẵng',
    categoryCode: 'ATTRACTION',
    relevance: true,
  };

  async function fakeAi(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
    const body =
      chunks.length > 0
        ? (JSON.parse(Buffer.concat(chunks).toString()) as unknown)
        : undefined;
    outbound.push({
      url: req.url,
      key: req.headers['x-api-key'] as string | undefined,
      body,
    });
    if (stall) return;
    if (upstreamStatus !== 200) {
      reply(res, upstreamStatus, { detail: 'Private upstream configuration' });
      return;
    }
    if (req.url === `/api/v1/places/${placeId}/reviews`) {
      reply(res, 200, {
        total: 1,
        items: [
          {
            review_id: 'rev-1',
            place_id: placeId,
            rating: 4.8,
            text: 'Không gian thoáng mát, view biển rất đẹp.',
            occurred_at: '2026-09-01T10:00:00+07:00',
          },
        ],
      });
      return;
    }
    if (req.url === '/api/v1/recommendations') {
      reply(res, 200, {
        user_id: (body as { user_id?: string }).user_id ?? userId,
        recommendations: [
          {
            place_id: placeId,
            place_type: 'Attraction',
            city: 'Đà Nẵng',
            score: 0.9,
            reasons: ['Gần biển'],
          },
        ],
      });
      return;
    }
    if (req.url === '/api/v1/trips/previews/import') {
      reply(res, 200, {
        draft_id: 'imported-draft-id',
        version: 1,
        result: {
          draft_id: 'imported-draft-id',
          trip_id: 'imported-draft-id',
          version: 1,
          user_id: userId,
          city: 'Đà Nẵng',
          preview_only: true,
          saved: false,
          status: 'planned',
          timezone: 'Asia/Ho_Chi_Minh',
          start_date: date,
          party_size: 2,
          summary: 'Imported snapshot',
          warnings: [],
          days: [
            {
              date,
              total_distance_km: 0,
              activities: [
                {
                  place_id: placeId,
                  start_time: date + 'T09:00:00+07:00',
                  end_time: date + 'T10:00:00+07:00',
                  notes: ['Đã đồng bộ'],
                },
              ],
            },
          ],
        },
      });
      return;
    }
    if (req.url === '/api/v1/chat') {
      const selectedMode = (body as { chat_mode?: string }).chat_mode;
      if (selectedMode === 'search' || selectedMode === 'recommendation') {
        reply(res, 200, {
          conversation_id: 'discovery-conversation',
          intent:
            selectedMode === 'search' ? 'place_search' : 'recommendation',
          status: 'answered',
          message: 'Kết quả khám phá',
          message_source: 'gemini',
          trip: null,
          discovery: {
            mode: selectedMode,
            pois: [
              {
                place_id: placeId,
                place_type: 'Restaurant',
                city: 'Đà Nẵng',
                score: 0.8,
                reasons: ['Phù hợp'],
              },
            ],
          },
        });
        return;
      }
      if ((body as { action_id?: string }).action_id) {
        reply(res, 200, {
          conversation_id: 'conversation-plan',
          intent: 'view_trip',
          status: 'answered',
          message: 'Thông tin địa điểm đã chọn.',
          message_source: 'workflow',
          degraded: false,
          trip: null,
          suggested_actions: [
            {
              id: draftId,
              label: 'Chi tiết địa điểm',
              kind: 'select',
              options: [{ id: placeId, label: 'Ngày 1 · Địa điểm' }],
              minSelections: 1,
              maxSelections: 1,
            },
          ],
        });
        return;
      }
      if ((body as { intent?: string }).intent !== 'recommendation') {
        const msg = String((body as { message?: string }).message ?? '');
        if (msg === 'chat temporarily unavailable') {
          reply(res, 200, {
            conversation_id: 'conversation-plan',
            intent: null,
            status: 'temporarily_unavailable',
            message: 'Bạn thử lại sau nhé.',
            message_source: 'template_fallback',
            degraded: true,
          });
          return;
        }
        if (msg.includes('cần làm rõ')) {
          reply(res, 200, {
            conversation_id: 'conversation-plan',
            intent: 'replanning',
            status: 'needs_clarification',
            message: 'Bạn muốn sửa ngày nào trong lịch trình?',
            message_source: 'template',
            degraded: false,
            pois: [],
            trip: null,
          });
          return;
        }
        const incomingDraftId = (body as { draft_id?: string | null }).draft_id;
        reply(res, 200, {
          conversation_id: 'conversation-plan',
          intent: incomingDraftId ? 'replanning' : 'trip_planning',
          status: incomingDraftId ? 'preview_updated' : 'preview_created',
          message: incomingDraftId
            ? 'Đã cập nhật ngày 1 theo yêu cầu của bạn.'
            : 'Mình đã tạo lịch một ngày; đây là bản xem trước.',
          message_source: 'template_fallback',
          degraded: true,
          pois: [],
          trip: {
            draft_id: incomingDraftId ?? draftId,
            trip_id: incomingDraftId ?? draftId,
            version: incomingDraftId ? 2 : 1,
            city: 'Đà Nẵng',
            user_id: userId,
            preview_only: true,
            saved: false,
            status: 'planned',
            timezone: 'Asia/Ho_Chi_Minh',
            start_date: date,
            party_size: 2,
            summary: 'Lịch một ngày',
            warnings: ['Tuyến ước tính'],
            last_edit: incomingDraftId ? { day: 1 } : null,
            days: [
              {
                date,
                total_distance_km: 6.4,
                activities: [
                  {
                    place_id: placeId,
                    start_time: date + 'T09:00:00+07:00',
                    end_time: date + 'T10:00:00+07:00',
                    notes: ['Tham quan buổi sáng'],
                  },
                ],
              },
            ],
          },
        });
        return;
      }
      reply(res, 200, {
        conversation_id: 'conversation-demo',
        intent: 'recommendation',
        status: 'answered',
        message: 'Mình gợi ý một địa điểm gần biển cho bạn.',
        message_source: 'gemini',
        degraded: false,
        pois: [
          {
            place_id: placeId,
            place_type: 'Restaurant',
            city: 'Đà Nẵng',
            score: 0.91,
            reasons: ['Phù hợp trải nghiệm ẩm thực'],
          },
        ],
      });
      return;
    }
    if (req.url === '/api/v1/search/places') {
      if ((body as { query?: string }).query === 'zqxvnotexistingzqxv') {
        reply(res, 200, { retrieval: 'local_exact_bge_bm25_rrf', offset: 1, limit: 1, total: 0, results: [] });
        return;
      }
      reply(res, 200, {
        retrieval: 'local_exact_bge_bm25_rrf',
        offset: 1,
        limit: 1,
        total: 2,
        results: [
          {
            place_id: placeId,
            semantic_score: 0.8,
            reasons: ['Gần biển và phù hợp ngữ nghĩa'],
          },
        ],
      });
      return;
    }
    reply(res, 200, {
      draft_id: draftId,
      result: {
        trip_id: draftId,
        user_id: userId,
        preview_only: true,
        saved: false,
        status: 'planned',
        timezone: 'Asia/Ho_Chi_Minh',
        start_date: date,
        party_size: 2,
        summary: 'Lịch một ngày',
        warnings: ['Tuyến ước tính'],
        days: [
          {
            date,
            activities: [
              {
                place_id: placeId,
                start_time: date + 'T09:00:00+07:00',
                end_time:
                  date +
                  (invalidPreview ? 'T08:00:00+07:00' : 'T10:00:00+07:00'),
                notes: ['Tham quan buổi sáng'],
              },
            ],
          },
        ],
      },
    });
  }

  const upstream = createServer((req, res) => {
    void fakeAi(req, res).catch(() => reply(res, 500, {}));
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', resolve),
    );
    const { port } = upstream.address() as AddressInfo;
    const module = await Test.createTestingModule({
      controllers: [TravelAiController],
      providers: [
        TravelAiService,
        PlaceSearchService,
        { provide: TRAVEL_AI, useClass: FastApiTravelAiClient },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
        { provide: APP_GUARD, useClass: AccessSessionGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: (key: string) =>
              ({
                AI_API_KEY: serviceKey,
                AI_BASE_URL: `http://127.0.0.1:${port}`,
                AI_TIMEOUT_MS: timeout,
              })[key],
          },
        },
        {
          provide: AuthService,
          useValue: {
            authenticate(token: string) {
              if (token === 'travel-ai-tourist-fixture')
                return { id: userId, role: UserRole.TOURIST };
              if (token === 'travel-ai-admin-fixture')
                return { id: userId, role: UserRole.ADMIN };
              throw new InvalidSessionException();
            },
          },
        },
        {
          provide: PlacesService,
          useValue: {
            findPage: findPlaces,
            registerCatalogChangeListener: jest.fn(() => jest.fn()),
            resolveAiPlaceIds: async (ids: string[]) =>
              Object.fromEntries(
                ids
                  .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
                  .map((id) => [id, id]),
              ),
            findCatalogOptions: jest.fn().mockResolvedValue({
              categories: [{ code: 'ATTRACTION', name: 'Điểm tham quan' }],
            }),
            findDetailsById: jest.fn().mockResolvedValue({
              place: {
                id: placeId,
                name: 'Địa điểm trong ứng dụng',
                city: 'Đà Nẵng',
                address: 'Sơn Trà, Đà Nẵng',
                status: PlaceStatus.ACTIVE,
                latitude: 16.0544,
                longitude: 108.2022,
                averageRating: 4.6,
                reviewCount: 591,
                openingHours: { display: '07:00 - 21:00' },
                bestVisitTimes: ['Buổi sáng'],
                estimatedVisitDurationMinutes: 60,
              },
              category: 'ATTRACTION',
              categories: [{ code: 'ATTRACTION', name: 'Điểm tham quan' }],
              primaryImageUrl: 'https://images.example/place.jpg',
              tags: ['Biển'],
              price: null,
            }),
          },
        },
        { provide: HotelsService, useValue: {} },
        {
          provide: TravelPreferencesService,
          useValue: { findForUser: preferences },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    configureHttpApplication(app);
    await app.init();
  });

  beforeEach(() => {
    timeout = 3000;
    upstreamStatus = 200;
    invalidPreview = false;
    stall = false;
    outbound.length = 0;
    preferences.mockClear();
    findPlaces.mockReset();
  });

  afterAll(async () => {
    await app?.close();
    upstream.closeAllConnections();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  const recommend = (data: object, session = cookie) =>
    request(app.getHttpServer())
      .post('/api/v1/ai/recommendations')
      .set('Cookie', session)
      .send(data);

  it('searches anonymously and hydrates only active places from the catalog', async () => {
    findPlaces.mockResolvedValue({
      total: 1,
      items: [
        {
          place: { id: placeId, name: 'Địa điểm trong ứng dụng' },
          price: null,
        },
      ],
    });
    const response = await request(app.getHttpServer())
      .post('/api/v1/ai/places/search')
      .send(searchInput)
      .expect(200);

    expect(outbound).toEqual([
      {
        url: '/api/v1/search/places',
        key: serviceKey,
        body: {
          method: 'hybrid',
          query: searchInput.search,
          filters: { city: 'Đà Nẵng', place_type: 'Attraction' },
          sort_by: 'relevance',
          sort_order: 'asc',
          offset: 1,
          limit: 1,
        },
      },
    ]);
    expect(findPlaces).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 1,
        search: undefined,
        status: PlaceStatus.ACTIVE,
        city: searchInput.city,
        categoryCode: searchInput.categoryCode,
      }),
      [placeId],
    );
    expect(response.body).toMatchObject({
      data: [
        {
          id: placeId,
          name: 'Địa điểm trong ứng dụng',
          aiReason: 'Gần biển và phù hợp ngữ nghĩa',
        },
      ],
      meta: { page: 2, limit: 1, total: 2 },
      searchMode: 'semantic',
    });
  });

  it('uses keyword search if FastAPI is unavailable', async () => {
    upstreamStatus = 503;
    findPlaces.mockResolvedValue({ total: 0, items: [] });
    await request(app.getHttpServer())
      .post('/api/v1/ai/places/search')
      .send(searchInput)
      .expect(200, {
        data: [],
        meta: { page: 2, limit: 1, total: 0 },
        searchMode: 'keyword',
        warnings: [
          'Tìm kiếm ngữ nghĩa chưa khả dụng; đang hiển thị kết quả từ khóa.',
        ],
      });
    expect(findPlaces).toHaveBeenCalledWith(
      expect.objectContaining({
        ...searchInput,
        status: PlaceStatus.ACTIVE,
      }),
    );
  });

  it('keeps an empty successful search in semantic mode without a keyword fallback', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/ai/places/search')
      .send({ ...searchInput, search: 'zqxvnotexistingzqxv' })
      .expect(200, {
        data: [],
        meta: { page: 2, limit: 1, total: 0 },
        searchMode: 'semantic',
        inferredFilters: null,
        warnings: [],
        unsupportedRequirements: [],
      });
    expect(findPlaces).not.toHaveBeenCalled();
  });

  it('protects the endpoint and rejects supplied user identity', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/ai/recommendations')
      .send({ query: 'Biển' })
      .expect(401);
    await recommend(
      { query: 'Biển' },
      'login_access=travel-ai-admin-fixture',
    ).expect(403);
    await recommend({ query: 'Biển', userId: 'someone-else' }).expect(400);
    expect(outbound).toHaveLength(0);
  });

  it('forwards saved preferences only when requested and uses local catalog links', async () => {
    const a = await recommend({
      query: '  Biển  ',
      usePreferences: true,
    }).expect(200);
    await recommend({ query: 'Biển', usePreferences: false }).expect(200);
    expect(preferences).toHaveBeenCalledTimes(1);
    expect(preferences).toHaveBeenCalledWith(userId);
    expect(outbound).toEqual([
      {
        url: '/api/v1/recommendations',
        key: serviceKey,
        body: {
          user_id: userId,
          query: 'Biển',
          mode: 'auto',
          exclude_place_ids: [],
          preference_alpha: 0.85,
          preferences: ['Thiên nhiên', 'Biển'],
          limit: 12,
        },
      },
      {
        url: '/api/v1/recommendations',
        key: serviceKey,
        body: {
          user_id: userId,
          query: 'Biển',
          mode: 'content_rating',
          exclude_place_ids: [],
          preference_alpha: 0.5,
          preferences: [],
          limit: 12,
        },
      },
    ]);
    expect(a.body).toEqual([
      expect.objectContaining({
        id: placeId,
        type: 'destination',
        name: 'Địa điểm trong ứng dụng',
        price: null,
        reason: 'Gần biển',
      }),
    ]);
  });

  it('orchestrates chat with server-owned identity and keeps restaurants', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Cookie', cookie)
      .send({
        message: 'Tôi muốn trải nghiệm ẩm thực Đà Nẵng',
        intent: 'recommendation',
        usePreferences: true,
      })
      .expect(200);

    expect(outbound).toEqual([
      {
        url: '/api/v1/chat',
        key: serviceKey,
        body: {
          user_id: userId,
          message: 'Tôi muốn trải nghiệm ẩm thực Đà Nẵng',
          intent: 'recommendation',
          conversation_id: null,
          context: { preferences: ['Thiên nhiên', 'Biển'] },
          use_llm: true,
          preview_only: false,
        },
      },
    ]);
    expect(result.body).toEqual(
      expect.objectContaining({
        intent: 'recommendation',
        messageSource: 'gemini',
        degraded: false,
        result: {
          type: 'recommendation',
          pois: [
            expect.objectContaining({
              id: placeId,
              type: 'restaurant',
              address: 'Sơn Trà, Đà Nẵng',
              category: 'Điểm tham quan',
              lat: 16.0544,
              lng: 108.2022,
              rating: 4.6,
              reviewCount: 591,
              image: 'https://images.example/place.jpg',
            }),
          ],
        },
      }),
    );
  });

  it('allows anonymous explore chat with a server-issued guest cookie and blocks planner fields', async () => {
    const first = await request(app.getHttpServer())
      .post('/api/v1/ai/explore/chat')
      .send({ message: 'Gợi ý địa điểm đẹp ở Đà Nẵng' })
      .expect(200);

    const setCookieHeader = first.headers['set-cookie'];
    const setCookies = Array.isArray(setCookieHeader)
      ? setCookieHeader
      : setCookieHeader
        ? [setCookieHeader]
        : [];
    const guestCookie = setCookies.find((entry) =>
      entry.startsWith('explore_guest='),
    );
    expect(guestCookie).toBeDefined();
    expect(first.body).toEqual(
      expect.objectContaining({
        intent: 'recommendation',
        result: {
          type: 'recommendation',
          pois: [
            expect.objectContaining({
              id: placeId,
              lat: 16.0544,
              lng: 108.2022,
              rating: 4.6,
              reviewCount: 591,
              image: 'https://images.example/place.jpg',
            }),
          ],
        },
      }),
    );

    const firstOutbound = outbound[0]?.body as { user_id?: string };
    expect(firstOutbound.user_id).toMatch(/^guest-/);

    await request(app.getHttpServer())
      .post('/api/v1/ai/explore/chat')
      .set('Cookie', guestCookie!.split(';')[0]!)
      .send({
        message: 'Thêm quán ăn gần biển',
        conversationId: first.body.conversationId as string,
        preferences: ['Biển', 'Ẩm thực', 'Biển'],
      })
      .expect(200);

    const secondOutbound = outbound[1]?.body as {
      user_id?: string;
      conversation_id?: string;
      context?: { preferences?: string[] };
    };
    expect(secondOutbound.user_id).toBe(firstOutbound.user_id);
    expect(secondOutbound.conversation_id).toBe(first.body.conversationId);
    expect(secondOutbound.context?.preferences).toEqual(['Biển', 'Ẩm thực']);

    await request(app.getHttpServer())
      .post('/api/v1/ai/explore/chat')
      .send({
        message: 'Lập lịch 2 ngày',
        intent: 'trip_planning',
      })
      .expect(400);
  });

  it('turns a chat planner result into a saveable preview during Gemini fallback', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Cookie', cookie)
      .send({
        message: 'Lập lịch Đà Nẵng một ngày',
        intent: 'trip_planning',
        planner: planInput,
      })
      .expect(200);

    expect(outbound[0]).toEqual(
      expect.objectContaining({
        url: '/api/v1/chat',
        body: expect.objectContaining({
          user_id: userId,
          use_llm: true,
          preview_only: true,
          context: expect.objectContaining({
            city: 'Đà Nẵng',
            days: 1,
            party_size: 2,
            duration_focus: [],
          }),
        }),
      }),
    );
    expect(outbound[0]?.body).not.toHaveProperty('intent');
    expect(result.body).toEqual(
      expect.objectContaining({
        intent: 'trip_planning',
        degraded: true,
        messageSource: 'template_fallback',
        result: {
          type: 'trip_preview',
          preview: expect.objectContaining({
            trip: expect.objectContaining({ id: draftId, userId }),
            stops: [expect.objectContaining({ placeId })],
          }),
        },
      }),
    );
  });

  it('turns a provider preview into a saveable draft without inventing cost', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/ai/trip-planner')
      .set('Cookie', cookie)
      .send(planInput)
      .expect(200);
    expect(outbound).toEqual([
      {
        url: '/api/v1/trips/preview',
        key: serviceKey,
        body: {
          user_id: userId,
          start_date: date,
          city: 'Đà Nẵng',
          days: 1,
          party_size: 2,
          preferences: ['Biển'],
          query: 'Cân bằng. Ưu tiên buổi sáng',
          stops_per_day: 3,
          routing_provider: 'configured',
          allow_estimated_routes: true,
        },
      },
    ]);
    expect(result.body).toEqual(
      expect.objectContaining({
        trip: expect.objectContaining({
          id: draftId,
          userId,
          status: 'DRAFT',
          budget: 3000000,
        }),
        stops: [
          expect.objectContaining({
            id: draftId + '-1',
            placeId,
            start: date + 'T09:00:00+07:00',
          }),
        ],
        activities: [],
        totalCost: null,
        warnings: ['Tuyến ước tính'],
      }),
    );
  });

  it('rejects invalid upstream time ranges', async () => {
    invalidPreview = true;
    const result = await request(app.getHttpServer())
      .post('/api/v1/ai/trip-planner')
      .set('Cookie', cookie)
      .send(planInput)
      .expect(502);
    expect(result.body.code).toBe('AI_INVALID_RESPONSE');
  });

  it.each([
    [401, 502, 'AI_UPSTREAM_ERROR'],
    [429, 429, 'AI_RATE_LIMITED'],
    [500, 502, 'AI_UPSTREAM_ERROR'],
    [503, 503, 'AI_UNAVAILABLE'],
  ])(
    'sanitizes upstream HTTP %i as HTTP %i',
    async (status, expected, code) => {
      upstreamStatus = status;
      const result = await recommend({ query: 'Biển' }).expect(expected);
      expect(result.body.code).toBe(code);
      expect(result.text).not.toContain('Private upstream configuration');
      expect(outbound).toHaveLength(1);
    },
  );

  it('bounds an unresponsive upstream without retrying', async () => {
    timeout = 80;
    stall = true;
    const result = await recommend({ query: 'Biển' }).expect(504);
    expect(result.body.code).toBe('AI_TIMEOUT');
    expect(outbound).toHaveLength(1);
  });

  it('fetches public place reviews from AI and falls back cleanly when AI is unavailable', async () => {
    const ok = await request(app.getHttpServer())
      .get(`/api/v1/ai/places/${placeId}/reviews`)
      .expect(200);
    expect(ok.body).toEqual({
      total: 1,
      items: [
        {
          id: 'rev-1',
          rating: 4.8,
          text: 'Không gian thoáng mát, view biển rất đẹp.',
          occurredAt: '2026-09-01T10:00:00+07:00',
        },
      ],
    });

    upstreamStatus = 503;
    const degraded = await request(app.getHttpServer())
      .get(`/api/v1/ai/places/${placeId}/reviews`)
      .expect(200);
    expect(degraded.body).toEqual({ total: 0, items: [] });
  });

  it('imports currentDraft snapshot before replanning chat and supports needs_clarification without preview', async () => {
    const replan = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Cookie', cookie)
      .send({
        intent: 'trip_planning',
        message: 'Ngày 1 tối đa 2 điểm',
        syncSnapshot: true,
        currentDraft: {
          city: 'Đà Nẵng',
          startDate: date,
          endDate: date,
          adults: 2,
          children: 0,
          budget: 4000000,
          stops: [
            {
              placeId,
              start: `${date}T09:00`,
              end: `${date}T10:00`,
              note: 'Ghi chú tay',
            },
          ],
        },
      })
      .expect(200);

    expect(outbound.map((call) => call.url)).toEqual([
      '/api/v1/trips/previews/import',
      '/api/v1/chat',
    ]);
    expect(outbound[1]?.body).toMatchObject({
      draft_id: 'imported-draft-id',
      expected_version: 1,
      context: {},
    });
    expect(replan.body.status).toBe('preview_updated');
    expect(replan.body.result.preview).toMatchObject({
      draftId: 'imported-draft-id',
      draftVersion: 2,
      changedDay: 1,
      totalDistanceKm: 6.4,
    });

    const clarify = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Cookie', cookie)
      .send({
        intent: 'trip_planning',
        draftId: 'imported-draft-id',
        message: 'Bỏ một điểm cần làm rõ',
      })
      .expect(200);
    expect(clarify.body.status).toBe('needs_clarification');
    expect(clarify.body.result).toEqual({ type: 'trip_preview', preview: null });
  });

  it('keeps active semantic search hits even when some AI results are inactive or missing', async () => {
    findPlaces.mockResolvedValue({
      total: 0,
      items: [],
    });
    const emptyRes = await request(app.getHttpServer())
      .post('/api/v1/ai/places/search')
      .send(searchInput)
      .expect(200);
    expect(emptyRes.body).toMatchObject({
      data: [],
      meta: { page: 2, limit: 1, total: 1 },
      searchMode: 'semantic',
    });
  });

  it('serves explore recommendations for guests and authenticated tourists', async () => {
    const guest = await request(app.getHttpServer())
      .post('/api/v1/ai/explore/recommendations')
      .send({ query: 'biển đẹp', city: 'Đà Nẵng' })
      .expect(200);
    expect(guest.body.personalized).toBe(false);
    expect(guest.body.items).toHaveLength(1);
    expect(guest.body.items[0]).toMatchObject({
      id: placeId,
      reason: 'Gần biển',
    });
    expect(outbound[0]?.body).toMatchObject({
      mode: 'content_rating',
    });

    const tourist = await request(app.getHttpServer())
      .post('/api/v1/ai/explore/recommendations')
      .set('Cookie', cookie)
      .send({})
      .expect(200);
    expect(tourist.body.personalized).toBe(true);
    expect(tourist.body.items).toHaveLength(1);
    expect(outbound[1]?.body).toMatchObject({
      user_id: userId,
      mode: 'auto',
    });
  });

  it('supports chat-first blank trip_planning without initial form or draft and omits upstream intent', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Cookie', cookie)
      .send({
        intent: 'trip_planning',
        requestId: '40000000-0000-4000-8000-000000000015',
        message: 'Lập lịch trình Đà Nẵng 2 ngày cho 2 người',
      })
      .expect(200);
    expect(res.body.status).toBe('preview_created');
    expect(res.body.result.preview).toBeTruthy();
    expect(outbound[0]?.body).not.toHaveProperty('intent');
    expect(outbound[0]?.body).toMatchObject({
      request_id: '40000000-0000-4000-8000-000000000015',
      preview_only: true,
      context: {},
    });
  });

  it('maps a degraded chat envelope without intent to service unavailable', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Cookie', cookie)
      .send({ intent: 'trip_planning', message: 'chat temporarily unavailable' })
      .expect(503);
    expect(response.body.code).toBe('AI_UNAVAILABLE');
  });

  it('forwards an issued action and selections with server-owned identity and preserves next actions', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Cookie', cookie)
      .send({
        intent: 'trip_planning',
        message: 'Chi tiết địa điểm',
        conversationId: 'conversation-plan',
        draftId,
        expectedVersion: 1,
        actionId: draftId,
        actionValues: { selectedIds: [placeId] },
      })
      .expect(200);
    expect(outbound[0]?.body).toMatchObject({
      user_id: userId,
      action_id: draftId,
      action_values: { selectedIds: [placeId] },
      draft_id: draftId,
      expected_version: 1,
      conversation_id: 'conversation-plan',
    });
    expect(response.body.result.preview).toBeNull();
    expect(response.body.suggestedActions[0]).toMatchObject({
      id: draftId,
      kind: 'select',
    });
    expect(response.body).not.toHaveProperty('user_id');
  });

  it.each(['search', 'recommendation'] as const)(
    'routes explore chat in %s mode and hydrates discovery POIs',
    async (mode) => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/ai/explore/chat')
        .set('Cookie', cookie)
        .send({ message: 'Khám phá Đà Nẵng', mode })
        .expect(200);
      expect(outbound).toHaveLength(1);
      expect(outbound[0]?.body).toMatchObject({
        user_id: userId,
        chat_mode: mode,
      });
      expect(response.body.discoveryMode).toBe(mode);
      expect(response.body.result.type).toBe('recommendation');
      expect(response.body.result.pois[0]).toMatchObject({
        id: placeId,
        type: 'restaurant',
      });
    },
  );
});
