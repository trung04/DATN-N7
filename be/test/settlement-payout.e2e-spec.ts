import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NextFunction, Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter';
import { configureHttpApplication } from '../src/common/http/configure-http-application';
import type { AuthenticatedRequest } from '../src/modules/auth/interfaces/authenticated-request.interface';
import { RolesGuard } from '../src/modules/authorization/guards/roles.guard';
import { SettlementsController } from '../src/modules/bookings/controllers/settlements.controller';
import { AdminAutomaticSettlementController } from '../src/modules/bookings/controllers/admin-automatic-settlement.controller';
import { AutomaticSettlementScheduleService } from '../src/modules/bookings/services/automatic-settlement-schedule.service';
import { SettlementsService } from '../src/modules/bookings/services/settlements.service';
import { UserRole } from '../src/modules/users/entities/user.entity';

const batchId = '11111111-1111-4111-8111-111111111111';
const ownerId = '22222222-2222-4222-8222-222222222222';
const adminId = '33333333-3333-4333-8333-333333333333';
const path = `/api/v1/settlements/${batchId}/payout`;
const schedulePath = '/api/v1/admin/settings/automatic-settlements';

describe('Administrator payout API', () => {
  let app: INestApplication<App>;
  const requestPayout = jest.fn();
  const update = jest.fn();
  const preview = jest.fn();
  const runNow = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [SettlementsController, AdminAutomaticSettlementController],
      providers: [RolesGuard, { provide: SettlementsService, useValue: { requestPayout } },
        { provide: AutomaticSettlementScheduleService, useValue: { update, preview, runNow } }],
    }).compile();
    app = module.createNestApplication();
    app.use((req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
      const role = req.headers['x-test-role'] === 'admin' ? UserRole.ADMIN : UserRole.HOTEL_OWNER;
      req.authUser = { id: role === UserRole.ADMIN ? adminId : ownerId, role } as AuthenticatedRequest['authUser'];
      next();
    });
    configureHttpApplication(app);
    app.useGlobalGuards(app.get(RolesGuard));
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();
  });

  beforeEach(() => requestPayout.mockReset());
  afterAll(async () => { await app.close(); });

  it('denies hotel owners and removes their former payout endpoint', async () => {
    await request(app.getHttpServer()).post(path).send({ revision: 2 }).expect(403);
    await request(app.getHttpServer()).post(`/api/v1/settlements/mine/${batchId}/payout`).send({ revision: 2 }).expect(404);
    expect(requestPayout).not.toHaveBeenCalled();
  });

  it('accepts a batch revision without accepting replacement payout details', async () => {
    await request(app.getHttpServer()).post(path).set('x-test-role', 'admin').send({ revision: 2, amount: 100_000 }).expect(400);
    expect(requestPayout).not.toHaveBeenCalled();

    requestPayout.mockResolvedValue({
      id: batchId,
      status: 'PROCESSING',
      transferMode: 'PAYOS',
      revision: 3,
      items: [],
      events: [],
      payoutRequestId: 'private-payout-reference',
    });
    const response = await request(app.getHttpServer()).post(path).set('x-test-role', 'admin').send({ revision: 2 }).expect(200);
    expect(requestPayout).toHaveBeenCalledWith(batchId, 2, { id: adminId, role: UserRole.ADMIN });
    expect(response.body).toMatchObject({ status: 'PROCESSING', transferMode: 'PAYOS', revision: 3 });
    expect(response.body).not.toHaveProperty('payoutRequestId');
  });

  it('allows only administrators to preview and save valid schedule input', async () => {
    const cadence = { frequency: 'WEEKLY', day: 1, runTime: '09:30' };
    const settings = { ...cadence, enabled: true, hotelIds: null, revision: 0 };
    update.mockResolvedValue({ ...settings, revision: 1 });
    preview.mockReturnValue({ nextRunAt: '2026-12-07T02:30:00.000Z' });
    await request(app.getHttpServer()).put(schedulePath).send(settings).expect(403);
    await request(app.getHttpServer()).post(`${schedulePath}/preview`).send(cadence).expect(403);
    await request(app.getHttpServer()).put(schedulePath).set('x-test-role', 'admin')
      .send({ ...settings, runTime: '25:00' }).expect(400);
    expect(update).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();

    await request(app.getHttpServer()).post(`${schedulePath}/preview`).set('x-test-role', 'admin').send(cadence).expect(200);
    expect(preview).toHaveBeenCalledWith(expect.objectContaining(cadence));
    await request(app.getHttpServer()).put(schedulePath).set('x-test-role', 'admin').send(settings).expect(200);
    expect(update).toHaveBeenCalledWith(expect.objectContaining(settings));
  });

  it('runs immediately for one hotel with admin authorization and a valid hotel UUID', async () => {
    const endpoint = `${schedulePath}/run-now`;
    const hotelId = '44444444-4444-4444-8444-444444444444';
    const result = {
      hotelId, periodStart: '2026-11-23', periodEnd: '2026-11-29', batchId,
      automatic: true, status: 'FAILED', bookingCount: 1, failureReason: 'Thông tin nhận tiền không hợp lệ.',
    };
    await request(app.getHttpServer()).post(endpoint).send({ hotelId }).expect(403);
    await request(app.getHttpServer()).post(endpoint).set('x-test-role', 'admin').send({ hotelId: 'invalid' }).expect(400);
    await request(app.getHttpServer()).post(endpoint).set('x-test-role', 'admin').send({ hotelId, amount: 3000 }).expect(400);
    expect(runNow).not.toHaveBeenCalled();

    runNow.mockResolvedValueOnce(result);
    const response = await request(app.getHttpServer()).post(endpoint).set('x-test-role', 'admin').send({ hotelId }).expect(200);
    expect(runNow).toHaveBeenCalledWith(hotelId, adminId);
    expect(response.body).toEqual(result);
  });
});
