import { ConflictException } from '@nestjs/common';
import { AuthorizationDeniedException } from '../../authorization/exceptions/authorization.exceptions';
import { HotelStatus } from '../../hotels/entities/hotel.entity';
import type { HotelsService } from '../../hotels/services/hotels.service';
import { UserRole } from '../../users/entities/user.entity';
import { BookingEntity, PaymentProvider } from '../entities/booking.entity';
import {
  SettlementBatchEntity,
  SettlementBatchStatus,
  SettlementTransferMode,
} from '../entities/settlement-batch.entity';
import { SettlementItemEntity } from '../entities/settlement-item.entity';
import type { SettlementRepository } from '../interfaces/settlement.repository.interface';
import type { PayosGateway } from '../interfaces/payos-gateway.interface';
import { SettlementsService } from './settlements.service';

describe('Production settlements', () => {
  const adminId = 'admin';
  const admin = { id: adminId, role: UserRole.ADMIN };
  const booking = Object.assign(new BookingEntity(), {
    id: 'booking',
    checkOutDate: '2026-11-15',
    amount: 1_000_000,
    appliedCommissionRate: 15,
    currency: 'VND',
    paymentProvider: PaymentProvider.LEGACY_LIVE,
  });
  const batch = Object.assign(new SettlementBatchEntity(), {
    id: 'batch',
    hotelId: 'hotel',
    ownerUserId: 'owner',
    revision: 2,
    currency: 'VND',
    netAmount: 850_000,
    bankNameSnapshot: 'Ngân hàng Techcombank',
    bankAccountNumberSnapshot: '0123456789',
    status: SettlementBatchStatus.APPROVED,
    transferMode: SettlementTransferMode.MANUAL,
    items: [Object.assign(new SettlementItemEntity(), { bookingId: booking.id, checkOutDateSnapshot: booking.checkOutDate })],
    events: [],
  });
  const repository: jest.Mocked<SettlementRepository> = {
    findById: jest.fn(),
    findPage: jest.fn(),
    findEligibleHotelIds: jest.fn(),
    findEligibleBookings: jest.fn(),
    countLivePayments: jest.fn(),
    createBatch: jest.fn(),
    transition: jest.fn(),
    findDuePayosPayoutIds: jest.fn(),
    findDueAutomaticPayouts: jest.fn(),
    findByHotelPeriod: jest.fn(),
    claimPayosPayoutCheck: jest.fn(),
  };
  const hotels = {
    getSettlementDestination: jest.fn().mockResolvedValue({ hotelId: 'hotel', checkOutTime: '12:00:00' }),
    findById: jest.fn().mockResolvedValue({ ownerUserId: batch.ownerUserId, checkOutTime: '12:00:00', status: HotelStatus.ACTIVE }),
  };
  const payos = {
    isPayoutConfigured: jest.fn().mockReturnValue(true),
    submitSettlementPayout: jest.fn(),
    getSettlementPayout: jest.fn(),
  };
  const service = new SettlementsService(
    repository,
    hotels as unknown as HotelsService,
    payos as unknown as PayosGateway,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findById.mockResolvedValue(batch);
    repository.countLivePayments.mockResolvedValue(1);
    repository.transition.mockResolvedValue({ ...batch, status: SettlementBatchStatus.PROCESSING });
    repository.claimPayosPayoutCheck.mockResolvedValue(true);
  });

  it('calculates the payable balance using the eligible payments', async () => {
    repository.findEligibleBookings.mockResolvedValue([booking]);
    repository.createBatch.mockResolvedValue(batch);
    hotels.getSettlementDestination.mockResolvedValueOnce({ hotelId: 'hotel', bankBin: '970407', checkOutTime: '12:00:00' });

    await service.create({ hotelId: 'hotel', periodStart: '2026-11-01', periodEnd: '2026-11-30' }, adminId);
    expect(repository.createBatch).toHaveBeenCalledWith(
      expect.objectContaining({ bookingCount: 1, commissionAmount: 150_000, netAmount: 850_000, payoutBankBin: '970407' }),
      [expect.objectContaining({ bookingId: booking.id })],
    );
  });

  it('keeps a booking marked completed before checkout out of a new batch', async () => {
    const currentPeriod = { hotelId: 'hotel', periodStart: '2026-11-01', periodEnd: '2026-11-30' };
    repository.findEligibleBookings.mockResolvedValue([booking]);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-15T04:59:59Z'));
    try {
      await expect(service.create(currentPeriod, adminId)).rejects.toThrow('No eligible paid bookings');
      expect(repository.createBatch).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it('does not send a payout from an existing batch before its bookings reach checkout', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-15T04:59:59Z'));
    try {
      await expect(service.findForAdmin(batch.id)).resolves.toMatchObject({
        payoutUnavailableReason: expect.stringContaining('chưa đến giờ trả phòng'),
      });
      await expect(service.requestPayout(batch.id, batch.revision, admin)).rejects.toThrow('chưa đến giờ trả phòng');
      expect(repository.transition).not.toHaveBeenCalled();
      expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it('lets an admin resume a previously started manual transfer', async () => {
    repository.findById.mockResolvedValue({ ...batch, status: SettlementBatchStatus.FAILED, processingAt: new Date() });
    const started = await service.start(batch.id, adminId);

    expect(started.status).toBe(SettlementBatchStatus.PROCESSING);
    expect(repository.transition).toHaveBeenCalledWith(expect.objectContaining({
      expectedStatus: SettlementBatchStatus.FAILED,
      nextStatus: SettlementBatchStatus.PROCESSING,
    }));
  });

  it('requires an administrator, an approved batch, and the current revision', async () => {
    await expect(service.requestPayout(batch.id, batch.revision, {
      id: batch.ownerUserId,
      role: UserRole.HOTEL_OWNER,
    })).rejects.toThrow(AuthorizationDeniedException);
    await expect(service.requestPayout(batch.id, 1, admin)).rejects.toThrow('đã thay đổi');
    await expect(service.start(batch.id, adminId)).rejects.toThrow('previously started');
    repository.findById.mockResolvedValueOnce({ ...batch, status: SettlementBatchStatus.DRAFT });
    await expect(service.requestPayout(batch.id, batch.revision, admin)).rejects.toThrow('chưa được duyệt');
    expect(repository.transition).not.toHaveBeenCalled();
    expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
  });

  it('approves a batch without submitting a payout', async () => {
    repository.transition.mockResolvedValueOnce(batch);

    await service.approve(batch.id, adminId);

    expect(repository.transition).toHaveBeenCalledWith(expect.objectContaining({
      expectedStatus: SettlementBatchStatus.DRAFT,
      nextStatus: SettlementBatchStatus.APPROVED,
      actorUserId: adminId,
    }));
    expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
  });

  it('does not submit when the approved batch contains test payments', async () => {
    repository.countLivePayments.mockResolvedValue(0);
    await expect(service.requestPayout(batch.id, batch.revision, admin)).rejects.toThrow('thử nghiệm');
    expect(repository.transition).not.toHaveBeenCalled();
    expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
  });

  it('submits one payout on concurrent admin confirmations and records the verified result', async () => {
    let current = { ...batch };
    repository.findById.mockImplementation(async () => current);
    repository.transition.mockImplementation(async input => {
      if (current.revision !== input.expectedRevision) throw new ConflictException();
      current = {
        ...current,
        status: input.nextStatus as SettlementBatchStatus,
        transferMode: (input.transferMode as SettlementTransferMode) ?? current.transferMode,
        payoutRequestId: input.payoutRequestId ?? current.payoutRequestId,
        payoutBankBin: input.payoutBankBin ?? current.payoutBankBin,
        payoutSubmittedAt: null,
        transferReference: input.transferReference ?? current.transferReference,
        revision: current.revision + 1,
      };
      return current;
    });
    payos.submitSettlementPayout.mockResolvedValue({ status: 'succeeded', reference: 'TX-01', payoutId: 'PAYOUT-01' });

    await Promise.all([
      service.requestPayout(batch.id, batch.revision, admin),
      service.requestPayout(batch.id, batch.revision, admin),
    ]);

    expect(payos.submitSettlementPayout).toHaveBeenCalledTimes(1);
    expect(payos.submitSettlementPayout).toHaveBeenCalledWith({
      requestId: expect.stringMatching(/^[0-9a-f]{32}$/),
      amount: batch.netAmount,
      destination: { bank: '970407', account: batch.bankAccountNumberSnapshot },
    });
    expect(current).toMatchObject({ status: SettlementBatchStatus.PAID, transferReference: 'TX-01' });
    expect(repository.transition).toHaveBeenCalledWith(expect.objectContaining({
      nextStatus: SettlementBatchStatus.PROCESSING,
      actorUserId: adminId,
    }));
    expect(repository.transition).toHaveBeenCalledWith(expect.objectContaining({
      nextStatus: SettlementBatchStatus.PAID,
      actorUserId: null,
    }));
  });

  it('looks up a previously submitted payout without sending another transfer', async () => {
    const processing = {
      ...batch,
      status: SettlementBatchStatus.PROCESSING,
      transferMode: SettlementTransferMode.PAYOS,
      payoutRequestId: 'payout-reference',
      payoutBankBin: '970407',
      payoutSubmittedAt: new Date(),
    };
    repository.findById.mockResolvedValue(processing);
    repository.findDuePayosPayoutIds.mockResolvedValue([processing.id]);
    payos.getSettlementPayout.mockResolvedValue({ status: 'pending' });
    await service.requestPayout(processing.id, batch.revision, admin);
    await service.processPendingPayouts();
    expect(payos.getSettlementPayout).toHaveBeenCalledWith(expect.objectContaining({ requestId: processing.payoutRequestId }));
    expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
    expect(repository.transition).not.toHaveBeenCalled();
  });

  it('does not let an admin confirm or fail a payOS payout', async () => {
    repository.findById.mockResolvedValue({ ...batch, transferMode: SettlementTransferMode.PAYOS, status: SettlementBatchStatus.PROCESSING });
    await expect(service.confirm(batch.id, 'TX-01', adminId)).rejects.toThrow('Only manual payouts');
    await expect(service.fail(batch.id, 'test', adminId)).rejects.toThrow('Only manual payouts');
    expect(repository.transition).not.toHaveBeenCalled();
  });

  it('rejects a legacy sandbox batch before starting any transfer', async () => {
    repository.findById.mockResolvedValue({ ...batch, transferMode: SettlementTransferMode.LEGACY_SIMULATED });

    await expect(service.start(batch.id, adminId)).rejects.toThrow('manual settlement');
    expect(repository.transition).not.toHaveBeenCalled();
  });

  it('approves and queues an automatic batch and leaves existing manual batches alone', async () => {
    const period = { hotelId: batch.hotelId, periodStart: '2026-11-01', periodEnd: '2026-11-30' };
    const destination = {
      hotelId: batch.hotelId, hotelName: 'Khách sạn', ownerUserId: batch.ownerUserId, checkOutTime: '12:00:00',
      bankName: batch.bankNameSnapshot, bankBin: '970407', bankAccountNumber: batch.bankAccountNumberSnapshot,
      bankAccountHolder: 'NGUYEN VAN A',
    };
    const automatic = { ...batch, automatic: true };
    hotels.getSettlementDestination.mockResolvedValueOnce(destination).mockResolvedValueOnce(destination);
    repository.findByHotelPeriod.mockResolvedValueOnce(null).mockResolvedValueOnce(batch);
    repository.findEligibleBookings.mockResolvedValue([booking]);
    repository.createBatch.mockResolvedValue({ ...automatic, status: SettlementBatchStatus.DRAFT });
    repository.transition.mockResolvedValueOnce(automatic)
      .mockResolvedValueOnce({ ...automatic, status: SettlementBatchStatus.PROCESSING });

    await expect(service.settleAutomatically(period, adminId)).resolves.toMatchObject({ status: SettlementBatchStatus.PROCESSING });
    await expect(service.settleAutomatically(period)).resolves.toBe(batch);

    expect(repository.createBatch).toHaveBeenCalledTimes(1);
    expect(repository.createBatch).toHaveBeenCalledWith(expect.objectContaining({ automatic: true, createdBy: null }), expect.any(Array));
    expect(repository.transition).toHaveBeenNthCalledWith(1, expect.objectContaining({
      nextStatus: SettlementBatchStatus.APPROVED, actorUserId: adminId, approvedBy: adminId,
    }));
    expect(repository.transition).toHaveBeenNthCalledWith(2, expect.objectContaining({
      nextStatus: SettlementBatchStatus.PROCESSING, actorUserId: adminId,
      payoutRequestId: expect.stringMatching(/^[0-9a-f]{32}$/),
    }));
    expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
  });

  it('returns the existing payout when a concurrent run has already approved and queued the batch', async () => {
    const period = { hotelId: batch.hotelId, periodStart: '2026-11-01', periodEnd: '2026-11-30' };
    const draft = { ...batch, automatic: true, status: SettlementBatchStatus.DRAFT };
    const processing = { ...draft, status: SettlementBatchStatus.PROCESSING };
    repository.findByHotelPeriod.mockResolvedValueOnce(draft);
    repository.transition.mockRejectedValueOnce(new ConflictException());
    repository.findById.mockResolvedValueOnce(processing);

    await expect(service.settleAutomatically(period, adminId)).resolves.toBe(processing);
    expect(repository.createBatch).not.toHaveBeenCalled();
    expect(repository.transition).toHaveBeenCalledTimes(1);
    expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
  });

  it('records an invalid bank account and queues a retry using corrected details', async () => {
    const period = { hotelId: batch.hotelId, periodStart: '2026-11-01', periodEnd: '2026-11-30' };
    const automatic = { ...batch, automatic: true };
    const recipient = {
      ownerUserId: batch.ownerUserId, bankName: batch.bankNameSnapshot, bankBin: '970407',
      bankAccountNumber: '', bankAccountHolder: 'NGUYEN VAN A',
    };
    repository.findByHotelPeriod.mockResolvedValueOnce(automatic);
    hotels.getSettlementDestination.mockResolvedValueOnce(recipient);
    await service.settleAutomatically(period);
    expect(repository.transition).toHaveBeenCalledWith(expect.objectContaining({
      nextStatus: SettlementBatchStatus.FAILED, transferMode: SettlementTransferMode.PAYOS,
      actorUserId: null, failureReason: expect.stringContaining('Tài khoản ngân hàng'),
    }));

    repository.findById.mockResolvedValueOnce({
      ...automatic, status: SettlementBatchStatus.FAILED, transferMode: SettlementTransferMode.PAYOS, payoutRequestId: 'old-attempt',
    });
    hotels.getSettlementDestination.mockResolvedValueOnce({ ...recipient, bankAccountNumber: '1234567890' });
    repository.transition.mockResolvedValueOnce({ ...automatic, status: SettlementBatchStatus.PROCESSING });
    await service.requestPayout(batch.id, batch.revision, admin);
    expect(repository.transition).toHaveBeenLastCalledWith(expect.objectContaining({
      expectedStatus: SettlementBatchStatus.FAILED, nextStatus: SettlementBatchStatus.PROCESSING,
      actorUserId: adminId, payoutRequestId: expect.stringMatching(/^[0-9a-f]{32}$/),
      bankSnapshot: expect.objectContaining({ bankAccountNumberSnapshot: '1234567890' }),
    }));
    expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
  });

  it('ignores stale jobs and reconciles a timed-out automatic payout by its original request ID', async () => {
    const requestId = 'automatic-attempt';
    const pending = {
      ...batch, automatic: true, status: SettlementBatchStatus.PROCESSING, transferMode: SettlementTransferMode.PAYOS,
      payoutRequestId: requestId, payoutBankBin: '970407', payoutSubmittedAt: null, bankAccountHolderSnapshot: 'NGUYEN VAN A',
    };
    repository.findById.mockResolvedValue(pending);
    await service.processAutomaticPayout(batch.id, 'old-attempt');
    expect(repository.claimPayosPayoutCheck).not.toHaveBeenCalled();

    hotels.getSettlementDestination.mockResolvedValueOnce({
      ownerUserId: batch.ownerUserId, bankName: pending.bankNameSnapshot, bankBin: pending.payoutBankBin,
      bankAccountNumber: pending.bankAccountNumberSnapshot, bankAccountHolder: pending.bankAccountHolderSnapshot,
    });
    payos.submitSettlementPayout.mockRejectedValueOnce(new Error('timeout'));
    await service.processAutomaticPayout(batch.id, requestId);
    expect(repository.transition).not.toHaveBeenCalled();

    repository.findById.mockResolvedValue({ ...pending, payoutSubmittedAt: new Date() });
    payos.getSettlementPayout.mockResolvedValueOnce({ status: 'succeeded', reference: 'TX-AUTO' });
    await service.processAutomaticPayout(batch.id, requestId);
    expect(payos.submitSettlementPayout).toHaveBeenCalledTimes(1);
    expect(payos.getSettlementPayout).toHaveBeenCalledWith(expect.objectContaining({ requestId }));
    expect(repository.transition).toHaveBeenCalledWith(expect.objectContaining({
      nextStatus: SettlementBatchStatus.PAID, transferReference: 'TX-AUTO',
    }));
  });

  describe('manual bulk draft creation', () => {
    const period = { periodStart: '2020-11-01', periodEnd: '2020-11-30' };
    const eligible = Object.assign(new BookingEntity(), booking, { bookingCode: 'DEMO-1', checkOutDate: '2020-11-15' });

    beforeEach(() => {
      repository.findByHotelPeriod.mockImplementation(async (id) => id === 'already' ? batch : null);
      repository.findEligibleBookings.mockImplementation(async (id) => id === 'no-bookings' ? [] : [eligible]);
      hotels.getSettlementDestination.mockImplementation(async (hotelId: string) => ({
        hotelId, hotelName: hotelId, ownerUserId: 'owner', checkOutTime: '12:00:00',
        bankName: 'Test bank', bankAccountHolder: 'Test owner', bankAccountNumber: hotelId === 'missing-bank' ? '' : '1234567890',
      }));
    });

    it('previews an existing draft, an eligible hotel, and skip reasons without creating anything', async () => {
      const rows = await service.previewBulk({
        ...period, scope: 'SELECTED', hotelIds: ['ready', 'already', 'missing-bank', 'no-bookings'],
      });
      expect(rows).toEqual(expect.arrayContaining([
        expect.objectContaining({ hotelId: 'ready', status: 'READY', bookingCount: 1, netAmount: 850_000 }),
        expect.objectContaining({ hotelId: 'already', status: 'EXISTS', batchId: batch.id }),
        expect.objectContaining({ hotelId: 'missing-bank', status: 'SKIPPED', reason: expect.stringContaining('tài khoản ngân hàng') }),
        expect.objectContaining({ hotelId: 'no-bookings', status: 'SKIPPED', reason: expect.stringContaining('Không có đơn') }),
      ]));
      expect(repository.findEligibleHotelIds).not.toHaveBeenCalled();
      expect(repository.createBatch).not.toHaveBeenCalled();
    });

    it('uses the backend scope for all and keeps successful drafts when another hotel fails', async () => {
      repository.findEligibleHotelIds.mockResolvedValue(['first', 'second']);
      const rows = await service.previewBulk({ ...period, scope: 'ALL' });
      const hotels = rows.flatMap((row) => row.status === 'READY' ? [{ hotelId: row.hotelId, version: row.version }] : []);
      expect(repository.findEligibleHotelIds).toHaveBeenCalledWith(period.periodStart, period.periodEnd);
      expect(hotels).toHaveLength(2);
      repository.createBatch.mockRejectedValueOnce(new ConflictException('Concurrent booking change'))
        .mockResolvedValueOnce({ ...batch, id: 'second-draft', status: SettlementBatchStatus.DRAFT });
      const results = await service.createBulk({ ...period, hotels }, adminId);
      expect(results.map(({ hotelId, status }) => [hotelId, status])).toEqual([['first', 'SKIPPED'], ['second', 'CREATED']]);
      expect(repository.createBatch).toHaveBeenLastCalledWith(expect.objectContaining({ createdBy: adminId, hotelId: 'second' }), expect.any(Array));
      expect(repository.transition).not.toHaveBeenCalled();
      expect(payos.submitSettlementPayout).not.toHaveBeenCalled();
    });

    it('returns the booking breakdown and rejects details from a stale preview', async () => {
      const [row] = await service.previewBulk({ ...period, scope: 'SELECTED', hotelIds: ['ready'] });
      if (row?.status !== 'READY') throw new Error('Expected an eligible hotel');
      const request = { ...period, version: row.version };
      await expect(service.previewDetails(row.hotelId, request)).resolves.toEqual([{
        bookingCode: 'DEMO-1', checkOutDate: '2020-11-15', grossAmount: 1_000_000,
        commissionRate: 15, commissionAmount: 150_000, netAmount: 850_000,
      }]);
      repository.findEligibleBookings.mockResolvedValueOnce([Object.assign(new BookingEntity(), eligible, { checkOutDate: '2020-11-16' })]);
      await expect(service.previewDetails(row.hotelId, request)).rejects.toBeInstanceOf(ConflictException);
      expect(repository.createBatch).not.toHaveBeenCalled();
    });

    it('rejects changed amounts and reports batches that already exist when a request is retried', async () => {
      const [row] = await service.previewBulk({ ...period, scope: 'SELECTED', hotelIds: ['ready'] });
      if (row?.status !== 'READY') throw new Error('Expected an eligible hotel');
      const request = { ...period, hotels: [{ hotelId: row.hotelId, version: row.version }] };
      repository.findEligibleBookings.mockResolvedValueOnce([{ ...eligible, amount: 2_000_000 }]);
      await expect(service.createBulk(request, adminId)).resolves.toEqual([
        expect.objectContaining({ status: 'SKIPPED', reason: expect.stringContaining('Số liệu đã thay đổi') }),
      ]);
      repository.findByHotelPeriod.mockResolvedValueOnce(batch);
      await expect(service.createBulk(request, adminId)).resolves.toEqual([expect.objectContaining({ status: 'EXISTS', batchId: batch.id })]);
      expect(repository.createBatch).not.toHaveBeenCalled();
    });
  });
});
