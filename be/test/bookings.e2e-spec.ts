import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter';
import { configureHttpApplication } from '../src/common/http/configure-http-application';
import { BookingsController } from '../src/modules/bookings/controllers/bookings.controller';
import { PayosWebhookController } from '../src/modules/bookings/controllers/payos-webhook.controller';
import {
  BookingEntity,
  BookingStatus,
  PaymentStatus,
  RefundStatus,
  SettlementStatus,
} from '../src/modules/bookings/entities/booking.entity';
import {
  BookingCheckoutNotReachedException,
  BookingNotFoundException,
  IdempotencyKeyReusedException,
} from '../src/modules/bookings/exceptions/booking.exceptions';
import { BookingsService } from '../src/modules/bookings/services/bookings.service';
import type { AuthenticatedRequest } from '../src/modules/auth/interfaces/authenticated-request.interface';
import { UserRole } from '../src/modules/users/entities/user.entity';
import type { NextFunction, Response } from 'express';

const bookingId = '11111111-1111-4111-8111-111111111111';
const hotelId = '22222222-2222-4222-8222-222222222222';
const touristId = '33333333-3333-4333-8333-333333333333';
const roomId = '44444444-4444-4444-8444-444444444444';
const idempotencyKey = '55555555-5555-4555-8555-555555555555';

const entity = (overrides: Partial<BookingEntity> = {}): BookingEntity =>
  Object.assign(new BookingEntity(), {
    id: bookingId,
    hotelId,
    touristId,
    bookingCode: 'BK-20261104-ABCDEF1234',
    createdAt: new Date('2026-11-04T00:00:00.000Z'),
    updatedAt: new Date('2026-11-04T00:00:00.000Z'),
    checkInDate: '2026-12-01',
    checkOutDate: '2026-12-03',
    adultCount: 2,
    childCount: 1,
    guestName: 'Nguyen Van A',
    guestEmail: 'guest@example.com',
    guestPhone: '0912345678',
    specialRequests: null,
    bookingStatus: BookingStatus.PENDING,
    cancelledAt: null,
    reservationExpiresAt: new Date('2099-12-03T00:00:00.000Z'),
    totalAmount: 1_000_000,
    currency: 'VND',
    appliedCommissionRate: 15,
    amount: 1_000_000,
    paymentMethod: null,
    paymentCreatedAt: null,
    paymentExpiresAt: null,
    paymentStatus: PaymentStatus.PENDING,
    paidAt: null,
    paymentTransactionId: null,
    settlementBaseAmount: null,
    commissionAmount: null,
    partnerReceivableAmount: null,
    settlementStatus: SettlementStatus.PENDING,
    transactionId: null,
    bankNameSnapshot: null,
    bankAccountNumberSnapshot: null,
    bankAccountHolderSnapshot: null,
    settledAt: null,
    cancellationPolicyId: null,
    cancellationWindowSnapshot: null,
    cancellationFeeRateSnapshot: null,
    cancellationDescriptionSnapshot: null,
    refundAmount: null,
    refundReason: null,
    refundStatus: RefundStatus.NONE,
    refundedAt: null,
    refundTransactionId: null,
    roomItems: [],
    ...overrides,
  });

describe('Bookings API (e2e)', () => {
  let app: INestApplication<App>;
  const service = {
    create: jest.fn(),
    findPageForActor: jest.fn(),
    findByIdForActor: jest.fn(),
    previewCancellationForActor: jest.fn(),
    cancelForActor: jest.fn(),
    completeForHotelOwner: jest.fn(),
    updateForActor: jest.fn(),
    createPayosPaymentForActor: jest.fn(),
    handlePayosWebhook: jest.fn(),
    settle: jest.fn(),
    refund: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [BookingsController, PayosWebhookController],
      providers: [{ provide: BookingsService, useValue: service }],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(
      (
        currentRequest: AuthenticatedRequest,
        _response: Response,
        next: NextFunction,
      ) => {
        currentRequest.authUser = {
          id: touristId,
          role: UserRole.TOURIST,
        } as never;
        next();
      },
    );
    configureHttpApplication(app);
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns the cancellation preview and accepts its version on confirmation', async () => {
    const version = 'b'.repeat(64);
    const preview = { version, currency: 'VND', policyName: 'Flexible', policyDescription: null, feeRate: 25,
      paidAmount: 2_000_000, feeAmount: 500_000, refundAmount: 1_500_000, refundMethod: 'ORIGINAL_BANK_ACCOUNT' };
    service.previewCancellationForActor.mockResolvedValue(preview);
    service.cancelForActor.mockResolvedValue(entity({ bookingStatus: BookingStatus.CANCELLED }));

    await request(app.getHttpServer()).get(`/api/v1/bookings/${bookingId}/cancellation-preview`)
      .expect(200).expect('Cache-Control', 'no-store').expect(preview);
    expect(service.previewCancellationForActor).toHaveBeenCalledWith(bookingId, { id: touristId, role: UserRole.TOURIST });
    await request(app.getHttpServer()).post(`/api/v1/bookings/${bookingId}/cancel`).send({ previewVersion: version }).expect(201);
    expect(service.cancelForActor).toHaveBeenCalledWith(bookingId, { id: touristId, role: UserRole.TOURIST }, version);
    await request(app.getHttpServer()).post(`/api/v1/bookings/${bookingId}/cancel`).send({ previewVersion: 'invalid' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/bookings/${bookingId}/cancel`).expect(201);
    expect(service.cancelForActor).toHaveBeenLastCalledWith(bookingId, { id: touristId, role: UserRole.TOURIST }, undefined);
  });

  it('returns a conflict when checkout has not been reached', async () => {
    service.completeForHotelOwner.mockRejectedValueOnce(new BookingCheckoutNotReachedException());
    await request(app.getHttpServer())
      .put(`/api/v1/bookings/${bookingId}/complete`)
      .expect(409)
      .expect('Content-Type', /application\/problem\+json/)
      .expect(({ body }) => {
        expect(body.code).toBe('BOOKING_CHECKOUT_NOT_REACHED');
      });
  });

  it('creates a booking and returns its location', async () => {
    service.create.mockResolvedValue({ booking: entity(), replayed: false });

    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        roomIds: [roomId],
        cancellationPolicyVersion: 'a'.repeat(64),
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        adultCount: 2,
        childCount: 1,
        guestName: ' Nguyen Van A ',
        guestEmail: ' Guest@Example.com ',
        guestPhone: '0912345678',
      })
      .expect(201)
      .expect('Location', `/api/v1/bookings/${bookingId}`)
      .expect('Idempotency-Replayed', 'false')
      .expect(({ body }) => {
        expect(body).toMatchObject({
          id: bookingId,
          hotelId,
          touristId,
          bookingCode: 'BK-20261104-ABCDEF1234',
          bookingStatus: BookingStatus.PENDING,
          paymentStatus: PaymentStatus.PENDING,
          settlementStatus: SettlementStatus.PENDING,
          refundStatus: RefundStatus.NONE,
        });
      });

    expect(service.create).toHaveBeenCalledWith(
      touristId,
      expect.objectContaining({
        guestName: 'Nguyen Van A',
        guestEmail: 'Guest@Example.com',
        roomIds: [roomId],
      }),
      idempotencyKey,
    );
  });

  it('marks a replayed create response', async () => {
    service.create.mockResolvedValue({ booking: entity(), replayed: true });

    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        roomIds: [roomId],
        cancellationPolicyVersion: 'a'.repeat(64),
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        adultCount: 2,
        childCount: 0,
        guestName: 'Guest',
        guestEmail: 'guest@example.com',
        guestPhone: '0912345678',
      })
      .expect(201)
      .expect('Idempotency-Replayed', 'true');
  });

  it('requires a UUID v4 Idempotency-Key', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Idempotency-Key', 'not-a-uuid')
      .send({})
      .expect(400);
  });

  it('does not allow callers to create a booking for another tourist', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        touristId: '99999999-9999-4999-8999-999999999999',
        roomIds: [roomId],
        cancellationPolicyVersion: 'a'.repeat(64),
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        adultCount: 2,
        childCount: 0,
        guestName: 'Guest',
        guestEmail: 'guest@example.com',
        guestPhone: '0912345678',
      })
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('VALIDATION_FAILED'));
  });

  it('rejects reuse of a key with a different request body', async () => {
    service.create.mockRejectedValue(new IdempotencyKeyReusedException());

    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        roomIds: [roomId],
        cancellationPolicyVersion: 'a'.repeat(64),
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        adultCount: 2,
        childCount: 0,
        guestName: 'Guest',
        guestEmail: 'guest@example.com',
        guestPhone: '0912345678',
      })
      .expect(409)
      .expect(({ body }) => {
        expect(body.code).toBe('IDEMPOTENCY_KEY_REUSED');
      });
  });

  it('rejects system-managed payment fields in the create request', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        roomIds: [roomId],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        adultCount: 1,
        childCount: 0,
        guestName: 'Guest',
        guestEmail: 'guest@example.com',
        guestPhone: '0912345678',
        totalAmount: 500_000,
        paymentStatus: PaymentStatus.PAID,
      })
      .expect(400)
      .expect('Content-Type', /application\/problem\+json/)
      .expect(({ body }) => {
        expect(body.code).toBe('VALIDATION_FAILED');
      });
  });

  it('creates a payOS payment URL without choosing a method', async () => {
    const pendingBooking = entity({
      paymentMethod: null,
      paymentStatus: PaymentStatus.PAYMENT_PENDING,
      paymentCreatedAt: new Date('2026-11-04T01:00:00.000Z'),
      paymentExpiresAt: new Date('2026-11-04T01:15:00.000Z'),
    });
    service.createPayosPaymentForActor.mockResolvedValue({
      bookingId,
      expiresAt: pendingBooking.paymentExpiresAt?.toISOString(),
      paymentUrl: 'https://pay.payos.vn/web/abcde123456789001',
    });

    await request(app.getHttpServer())
      .put(`/api/v1/bookings/${bookingId}/payment/payos`)
      .send({ locale: 'vn' })
      .expect(200)
      .expect(({ body }) => {
        expect(body.bookingId).toBe(bookingId);
        expect(body.paymentUrl).toContain('pay.payos.vn');
      });

    expect(service.createPayosPaymentForActor).toHaveBeenCalledWith(
      bookingId,
      expect.objectContaining({ id: touristId }),
    );
  });

  it('does not expose the old QR-only payment endpoint', async () => {
    await request(app.getHttpServer())
      .put(`/api/v1/bookings/${bookingId}/payment/qr`)
      .send({ locale: 'vn' })
      .expect(404);
  });

  it('acknowledges a payOS webhook through the POST route', async () => {
    service.handlePayosWebhook.mockResolvedValue(undefined);
    const payload = { code: '00', data: { orderCode: 123 }, signature: 'sample' };
    await request(app.getHttpServer())
      .post('/api/v1/payments/payos/webhook')
      .send(payload)
      .expect(200)
      .expect({ success: true });
    expect(service.handlePayosWebhook).toHaveBeenCalledWith(payload);
  });

  it('does not expose manual payment completion after payOS integration', async () => {
    await request(app.getHttpServer())
      .put(`/api/v1/bookings/${bookingId}/payment/complete`)
      .send({ paymentTransactionId: 'FORGED' })
      .expect(404);
  });

  it('maps a missing booking to problem details', async () => {
    service.findByIdForActor.mockRejectedValue(
      new BookingNotFoundException(bookingId),
    );

    await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bookingId}`)
      .expect(404)
      .expect('Content-Type', /application\/problem\+json/)
      .expect(({ body }) => {
        expect(body.code).toBe('BOOKING_NOT_FOUND');
      });
  });

  it('accepts touristStatus and serializes hotelName in the booking list response', async () => {
    service.findPageForActor.mockResolvedValue({
      items: [entity({ hotelName: 'Sun Hotel' })],
      total: 1,
    });

    await request(app.getHttpServer())
      .get('/api/v1/bookings?page=1&limit=12&touristStatus=PENDING_PAYMENT')
      .expect(200)
      .expect(({ body }) => {
        expect(body.meta).toEqual({ page: 1, limit: 12, total: 1 });
        expect(body.data).toHaveLength(1);
        expect(body.data[0]).toMatchObject({
          id: bookingId,
          hotelId,
          hotelName: 'Sun Hotel',
        });
      });

    expect(service.findPageForActor).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 1,
        limit: 12,
        touristStatus: 'PENDING_PAYMENT',
      }),
      { id: touristId, role: UserRole.TOURIST },
    );
  });

  it('does not expose a hard-delete booking endpoint', async () => {
    await request(app.getHttpServer())
      .delete(`/api/v1/bookings/${bookingId}`)
      .expect(404);
  });
});
