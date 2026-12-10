import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { HotelOwnerNotFoundException } from '../../hotel-owners/exceptions/hotel-owner.exceptions';
import { HotelStatus } from '../../hotels/entities/hotel.entity';
import { HotelNotFoundException } from '../../hotels/exceptions/hotel.exceptions';
import { HotelsService } from '../../hotels/services/hotels.service';
import { AuthorizationDeniedException } from '../../authorization/exceptions/authorization.exceptions';
import type { AuthorizationActor } from '../../authorization/interfaces/authorization-actor.interface';
import { UserRole } from '../../users/entities/user.entity';
import { BookingEntity } from '../entities/booking.entity';
import {
  SettlementBatchStatus,
  SettlementTransferMode,
} from '../entities/settlement-batch.entity';
import { SETTLEMENT_REPOSITORY } from '../interfaces/settlement.repository.interface';
import type {
  SettlementBatchData,
  SettlementBatchWithItems,
  SettlementRepository,
  SettlementItemData,
  SettlementTransition,
} from '../interfaces/settlement.repository.interface';
import { PAYOS_GATEWAY } from '../interfaces/payos-gateway.interface';
import type { PayosGateway, PayosRefundInput, PayosRefundResult } from '../interfaces/payos-gateway.interface';
import { resolveBankBin } from '../../hotel-owners/catalog/vietqr-banks';
import type { CreateSettlementBatchRequest, SettlementPeriodRequest } from '../dtos/requests/create-settlement-batch.request';
import type { CreateSettlementBatchesRequest, PreviewSettlementBatchesRequest, PreviewSettlementDetailsRequest } from '../dtos/requests/bulk-settlement-batches.request';
import type { SettlementCreationResult, SettlementPreviewIssue, SettlementPreviewItem, SettlementPreviewReady, SettlementPreviewRow } from '../dtos/responses/bulk-settlement-batches.response';
import { hasReachedCheckout } from './booking-checkout';

const PAYOUT_POLL_INTERVAL_MS = 10_000;
const PAYOUT_RECHECK_MS = 30_000;
const PAYOUTS_PER_POLL = 10;
const CHECKOUT_PENDING = 'Kỳ đối soát có đơn chưa đến giờ trả phòng.';
const PREVIEW_CONCURRENCY = 8;

type SettlementDestination = Awaited<ReturnType<HotelsService['getSettlementDestination']>>;
type PreparedSettlement = { batch: SettlementBatchData; items: SettlementItemData[] };
type InspectedSettlement =
  | { row: SettlementPreviewReady; prepared: PreparedSettlement }
  | { row: SettlementPreviewIssue };

@Injectable()
export class SettlementsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SettlementsService.name);
  private payoutPoller?: ReturnType<typeof setInterval>;
  private processingPayouts = false;

  constructor(
    @Inject(SETTLEMENT_REPOSITORY)
    private readonly repository: SettlementRepository,
    private readonly hotelsService: HotelsService,
    @Inject(PAYOS_GATEWAY)
    private readonly payos: PayosGateway,
  ) {}

  onModuleInit(): void {
    this.payoutPoller = setInterval(() => { void this.processPendingPayouts(); }, PAYOUT_POLL_INTERVAL_MS);
    this.payoutPoller.unref();
  }

  onModuleDestroy(): void {
    if (this.payoutPoller) clearInterval(this.payoutPoller);
  }

  findPage(filters: {
    hotelId?: string;
    status?: string;
    ownerUserId?: string;
  }) {
    return this.repository.findPage(filters);
  }

  async findById(id: string): Promise<SettlementBatchWithItems> {
    const batch = await this.repository.findById(id);
    if (!batch) throw new NotFoundException('Settlement batch not found.');
    return batch;
  }

  findMine(ownerUserId: string) {
    return this.repository.findPage({ ownerUserId });
  }

  async findForAdmin(id: string) {
    const batch = await this.findById(id);
    const canRequest = this.canRequestPayout(batch);
    const recipient = canRequest ? await this.refreshAutomaticRecipient(batch) : batch;
    return {
      ...recipient,
      payoutUnavailableReason: canRequest ? await this.payoutUnavailableReason(recipient) : null,
    };
  }

  async requestPayout(id: string, revision: number, actor: AuthorizationActor): Promise<SettlementBatchWithItems> {
    if (actor.role !== UserRole.ADMIN) throw new AuthorizationDeniedException();
    return this.queuePayout(await this.findById(id), revision, actor.id);
  }

  private async queuePayout(batch: SettlementBatchWithItems, revision: number, actorId: string | null) {
    if (this.hasActivePayout(batch)) return batch;
    if (!this.canRequestPayout(batch) || batch.revision !== revision) {
      throw new ConflictException('Kỳ đối soát đã thay đổi hoặc chưa được duyệt. Hãy kiểm tra lại trước khi xác nhận chi trả.');
    }
    if (!this.payos.isPayoutConfigured()) throw new ServiceUnavailableException('Kênh chi payOS chưa sẵn sàng.');
    const recipient = await this.refreshAutomaticRecipient(batch);
    const bankBin = recipient.payoutBankBin ?? resolveBankBin(recipient.bankNameSnapshot);
    const unavailable = await this.payoutUnavailableReason(recipient, bankBin);
    if (unavailable) throw new ConflictException(unavailable);

    let queued: SettlementBatchWithItems;
    try {
      queued = await this.transition(batch.id, batch.status, SettlementBatchStatus.PROCESSING, {
        expectedRevision: revision,
        transferMode: SettlementTransferMode.PAYOS,
        payoutRequestId: randomUUID().replaceAll('-', ''),
        payoutBankBin: bankBin!,
        bankSnapshot: batch.automatic ? {
          bankNameSnapshot: recipient.bankNameSnapshot,
          bankAccountNumberSnapshot: recipient.bankAccountNumberSnapshot,
          bankAccountHolderSnapshot: recipient.bankAccountHolderSnapshot,
          payoutBankBin: bankBin!,
        } : undefined,
        eventNote: actorId
          ? 'Quản trị viên đã xác nhận chi trả cho khách sạn qua payOS.'
          : 'Hệ thống đã xếp hàng chi trả qua payOS.',
      }, actorId);
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      const latest = await this.findById(batch.id);
      if (this.hasActivePayout(latest)) return latest;
      throw error;
    }

    // For automatic payouts the committed PROCESSING row is the durable queue source.
    if (queued.automatic) return queued;
    await this.checkPayout(queued, new Date(Date.now() - PAYOUT_RECHECK_MS));
    return this.findById(queued.id);
  }

  findDueAutomaticPayouts() {
    if (!this.payos.isPayoutConfigured()) return Promise.resolve([]);
    return this.repository.findDueAutomaticPayouts(new Date(Date.now() - PAYOUT_RECHECK_MS), PAYOUTS_PER_POLL);
  }

  async processAutomaticPayout(id: string, requestId: string): Promise<void> {
    const batch = await this.repository.findById(id);
    if (!batch?.automatic || batch.payoutRequestId !== requestId || !this.payos.isPayoutConfigured()) return;
    await this.checkPayout(batch, new Date(Date.now() - PAYOUT_RECHECK_MS));
  }

  async processPendingPayouts(): Promise<void> {
    if (this.processingPayouts || !this.payos.isPayoutConfigured()) return;
    this.processingPayouts = true;
    try {
      const checkBefore = new Date(Date.now() - PAYOUT_RECHECK_MS);
      const ids = await this.repository.findDuePayosPayoutIds(checkBefore, PAYOUTS_PER_POLL);
      for (const id of ids) {
        try {
          const batch = await this.repository.findById(id);
          if (batch) await this.checkPayout(batch, checkBefore);
        } catch {
          this.logger.warn('Could not reconcile a payOS hotel payout.');
        }
      }
    } catch {
      this.logger.warn('Could not load pending payOS hotel payouts.');
    } finally {
      this.processingPayouts = false;
    }
  }

  private async checkPayout(batch: SettlementBatchWithItems, checkBefore: Date): Promise<void> {
    const { payoutRequestId, payoutBankBin } = batch;
    if (batch.transferMode !== SettlementTransferMode.PAYOS || batch.status !== SettlementBatchStatus.PROCESSING ||
        !payoutRequestId || !payoutBankBin) return;
    const submit = batch.payoutSubmittedAt === null;
    let failureReason: string | null = null;
    if (submit) {
      const hotel = await this.hotelsService.findById(batch.hotelId);
      if (hotel.ownerUserId !== batch.ownerUserId) {
        failureReason = 'Chủ khách sạn đã thay đổi trước khi gửi lệnh chi.';
      } else if (batch.automatic && hotel.status !== HotelStatus.ACTIVE) {
        failureReason = 'Khách sạn đã ngừng hoạt động trước khi gửi lệnh chi.';
      } else if (!this.hasReachedAllCheckouts(batch, hotel.checkOutTime)) {
        return;
      } else if (batch.automatic) {
        const recipient = await this.refreshAutomaticRecipient(batch);
        if (recipient.bankAccountNumberSnapshot !== batch.bankAccountNumberSnapshot ||
            recipient.payoutBankBin !== batch.payoutBankBin ||
            recipient.bankAccountHolderSnapshot !== batch.bankAccountHolderSnapshot) {
          failureReason = 'Thông tin tài khoản nhận đã thay đổi. Kiểm tra và thử chi trả lại.';
        }
      }
    }
    if (!await this.repository.claimPayosPayoutCheck(batch.id, payoutRequestId, submit, checkBefore)) return;
    if (failureReason) {
      await this.transition(batch.id, batch.status, SettlementBatchStatus.FAILED, {
        expectedRevision: batch.revision,
        failureReason,
      }, null);
      return;
    }
    const input: PayosRefundInput = {
      requestId: payoutRequestId,
      amount: batch.netAmount,
      destination: { bank: payoutBankBin, account: batch.bankAccountNumberSnapshot.trim() },
    };

    let result: PayosRefundResult;
    try {
      result = submit ? await this.payos.submitSettlementPayout(input) : await this.payos.getSettlementPayout(input);
    } catch {
      // An uncertain submission is reconciled by its existing reference. Never send a second payout.
      this.logger.warn('A payOS hotel payout still needs reconciliation.');
      return;
    }
    if (result.status === 'succeeded' && result.reference) {
      await this.transition(batch.id, batch.status, SettlementBatchStatus.PAID, {
        expectedRevision: batch.revision,
        transferReference: result.reference,
        providerTransferId: result.payoutId,
        eventNote: 'payOS xác nhận đã chuyển tiền cho khách sạn.',
      }, null);
    } else if (result.status === 'rejected') {
      await this.transition(batch.id, batch.status, SettlementBatchStatus.FAILED, {
        expectedRevision: batch.revision,
        failureReason: 'payOS xác nhận giao dịch chi trả không thành công.',
      }, null);
    }
  }

  private canRequestPayout(batch: SettlementBatchWithItems): boolean {
    return (batch.status === SettlementBatchStatus.APPROVED && batch.transferMode === SettlementTransferMode.MANUAL) ||
      (batch.status === SettlementBatchStatus.FAILED && batch.transferMode === SettlementTransferMode.PAYOS);
  }

  private hasActivePayout(batch: SettlementBatchWithItems): boolean {
    return batch.transferMode === SettlementTransferMode.PAYOS &&
      [SettlementBatchStatus.PROCESSING, SettlementBatchStatus.PAID].includes(batch.status);
  }

  private async refreshAutomaticRecipient(batch: SettlementBatchWithItems): Promise<SettlementBatchWithItems> {
    if (!batch.automatic) return batch;
    const destination = await this.hotelsService.getSettlementDestination(batch.hotelId, true).catch((error: unknown) => {
      if (error instanceof HotelOwnerNotFoundException) return null;
      throw error;
    });
    if (!destination) return { ...batch, payoutBankBin: null, bankNameSnapshot: '', bankAccountNumberSnapshot: '', bankAccountHolderSnapshot: '' };
    if (destination.ownerUserId !== batch.ownerUserId) return batch;
    return {
      ...batch,
      bankNameSnapshot: destination.bankName,
      bankAccountNumberSnapshot: destination.bankAccountNumber.trim(),
      bankAccountHolderSnapshot: destination.bankAccountHolder.trim(),
      payoutBankBin: destination.bankBin ?? resolveBankBin(destination.bankName),
    };
  }

  private async payoutUnavailableReason(
    batch: SettlementBatchWithItems,
    bankBin = batch.payoutBankBin ?? resolveBankBin(batch.bankNameSnapshot),
  ): Promise<string | null> {
    if (!this.payos.isPayoutConfigured()) return 'Kênh chi payOS chưa sẵn sàng.';
    if (batch.currency !== 'VND' || !Number.isSafeInteger(batch.netAmount) || batch.netAmount <= 0) {
      return 'Kỳ đối soát cần có số tiền VND nguyên và lớn hơn 0 để chi qua payOS.';
    }
    if (!bankBin || !/^\d{4,24}$/.test(batch.bankAccountNumberSnapshot.trim())) {
      return 'Tài khoản ngân hàng trong bảng kê chưa hỗ trợ chi qua payOS.';
    }
    if (batch.automatic && (!/^\d{6}$/.test(bankBin) || !batch.bankAccountHolderSnapshot.trim())) {
      return 'Tài khoản nhận tiền chưa có đủ thông tin ngân hàng và chủ tài khoản.';
    }
    const bookingIds = batch.items.map((item) => item.bookingId);
    if (!bookingIds.length || await this.repository.countLivePayments(bookingIds) !== bookingIds.length) {
      return 'Kỳ đối soát có booking thử nghiệm hoặc chưa đủ điều kiện chi trả.';
    }
    const hotel = await this.hotelsService.findById(batch.hotelId);
    if (hotel.ownerUserId !== batch.ownerUserId) {
      return 'Chủ khách sạn đã thay đổi so với thông tin trong bảng kê.';
    }
    if (batch.automatic && hotel.status !== HotelStatus.ACTIVE) return 'Khách sạn hiện chưa hoạt động.';
    return this.hasReachedAllCheckouts(batch, hotel.checkOutTime) ? null : CHECKOUT_PENDING;
  }

  private hasReachedAllCheckouts(batch: SettlementBatchWithItems, checkOutTime: string): boolean {
    const now = Date.now();
    return batch.items.every((item) => hasReachedCheckout(item.checkOutDateSnapshot, checkOutTime, now));
  }

  async create(input: CreateSettlementBatchRequest, adminUserId: string): Promise<SettlementBatchWithItems> {
    const batch = await this.buildBatch(input, adminUserId);
    if (!batch) throw new ConflictException('No eligible paid bookings were found in this period.');
    return batch;
  }

  async previewBulk(input: PreviewSettlementBatchesRequest): Promise<SettlementPreviewRow[]> {
    this.assertPeriod(input);
    const { periodStart, periodEnd } = input;
    const hotelIds = input.scope === 'ALL'
      ? await this.repository.findEligibleHotelIds(periodStart, periodEnd)
      : input.hotelIds ?? [];
    const rows: SettlementPreviewRow[] = [];
    for (let index = 0; index < hotelIds.length; index += PREVIEW_CONCURRENCY) {
      const slice = hotelIds.slice(index, index + PREVIEW_CONCURRENCY);
      const inspected = await Promise.all(slice.map(async (hotelId) => {
        const { row } = await this.inspectBulkHotel({ hotelId, periodStart, periodEnd }, null);
        return row;
      }));
      rows.push(...inspected);
    }
    return rows.sort((first, second) =>
      (first.hotelName ?? first.hotelId).localeCompare(second.hotelName ?? second.hotelId, 'vi') ||
      first.hotelId.localeCompare(second.hotelId),
    );
  }

  async previewDetails(hotelId: string, input: PreviewSettlementDetailsRequest): Promise<SettlementPreviewItem[]> {
    this.assertPeriod(input);
    const { periodStart, periodEnd, version } = input;
    const inspected = await this.inspectBulkHotel({ hotelId, periodStart, periodEnd }, null);
    if (inspected.row.status === 'FAILED') {
      throw new ServiceUnavailableException(inspected.row.reason);
    }
    if (!('prepared' in inspected) || inspected.row.version !== version) {
      throw new ConflictException('Số liệu bảng kê đã thay đổi. Hãy xem trước lại để cập nhật danh sách đơn.');
    }
    return inspected.prepared.items.map((item) => ({
      bookingCode: item.bookingCodeSnapshot,
      checkOutDate: item.checkOutDateSnapshot,
      grossAmount: Number(item.grossAmount),
      commissionRate: Number(item.commissionRateSnapshot),
      commissionAmount: Number(item.commissionAmount),
      netAmount: Number(item.netAmount),
    }));
  }

  async createBulk(input: CreateSettlementBatchesRequest, adminId: string): Promise<SettlementCreationResult[]> {
    this.assertPeriod(input);
    const results: SettlementCreationResult[] = [];
    const { periodStart, periodEnd } = input;
    for (const { hotelId, version } of input.hotels) {
      const inspected = await this.inspectBulkHotel({ hotelId, periodStart, periodEnd }, adminId);
      if (!('prepared' in inspected)) {
        results.push(inspected.row);
        continue;
      }
      const { hotelName } = inspected.row;
      const hotel = { hotelId, hotelName };
      if (inspected.row.version !== version) {
        results.push({ ...hotel, status: 'SKIPPED', reason: 'Số liệu đã thay đổi. Hãy xem trước lại.' });
        continue;
      }
      const { batch, items } = inspected.prepared;
      try {
        const created = await this.repository.createBatch(batch, items);
        results.push({ ...hotel, status: 'CREATED', batchId: created.id });
      } catch (error) {
        const existing = await this.repository.findByHotelPeriod(hotelId, periodStart, periodEnd).catch(() => null);
        if (existing) {
          results.push({ ...hotel, status: 'EXISTS', batchId: existing.id });
        } else {
          results.push(this.bulkIssue(hotel, error));
        }
      }
    }
    return results;
  }

  private async inspectBulkHotel(input: CreateSettlementBatchRequest, adminId: string | null): Promise<InspectedSettlement> {
    const { hotelId, periodStart, periodEnd } = input;
    const hotel: { hotelId: string; hotelName?: string } = { hotelId };
    try {
      const existing = await this.repository.findByHotelPeriod(hotelId, periodStart, periodEnd);
      if (existing) {
        return { row: { ...hotel, hotelName: existing.hotelNameSnapshot, status: 'EXISTS', batchId: existing.id } };
      }
      const [destination, candidates] = await Promise.all([
        this.hotelsService.getSettlementDestination(hotelId, true),
        this.repository.findEligibleBookings(hotelId, periodStart, periodEnd),
      ]);
      hotel.hotelName = destination.hotelName;
      const prepared = this.assembleBatch(input, adminId, destination, candidates);
      if (!prepared) {
        return { row: { ...hotel, status: 'SKIPPED', reason: 'Không có đơn đủ điều kiện trong kỳ.' } };
      }
      if (![destination.bankName, destination.bankAccountNumber, destination.bankAccountHolder].every((value) => value.trim())) {
        return { row: { ...hotel, status: 'SKIPPED', reason: 'Thiếu thông tin tài khoản ngân hàng.' } };
      }
      const { bookingCount, currency, grossAmount, commissionAmount, netAmount } = prepared.batch;
      const items = prepared.items.map(({
        bookingId, bookingCodeSnapshot, checkOutDateSnapshot, grossAmount, commissionRateSnapshot, commissionAmount, currencySnapshot,
      }) => ({ bookingId, bookingCodeSnapshot, checkOutDateSnapshot, grossAmount, commissionRateSnapshot, commissionAmount, currencySnapshot }))
        .sort((first, second) => first.bookingId.localeCompare(second.bookingId));
      const version = createHash('sha256').update(JSON.stringify({ hotelId, periodStart, periodEnd, items })).digest('hex');
      return { row: { ...hotel, status: 'READY', version, bookingCount, currency, grossAmount, commissionAmount, netAmount }, prepared };
    } catch (error) {
      return { row: this.bulkIssue(hotel, error) };
    }
  }

  private bulkIssue(hotel: { hotelId: string; hotelName?: string }, error: unknown): SettlementPreviewIssue {
    if (error instanceof HotelNotFoundException || error instanceof HotelOwnerNotFoundException) {
      return { ...hotel, status: 'SKIPPED', reason: 'Không tìm thấy khách sạn hoặc hồ sơ chủ khách sạn.' };
    }
    if (error instanceof ConflictException) {
      return { ...hotel, status: 'SKIPPED', reason: 'Dữ liệu đối soát có xung đột. Hãy kiểm tra lại bảng kê và các đơn trong kỳ.' };
    }
    this.logger.error(`Failed to process bulk settlement for hotel ${hotel.hotelId}.`);
    return { ...hotel, status: 'FAILED', reason: 'Không thể xử lý bảng kê lúc này. Vui lòng thử lại.' };
  }

  async settleAutomatically(
    input: CreateSettlementBatchRequest,
    adminId: string | null = null,
  ): Promise<SettlementBatchWithItems | null> {
    const existing = () => this.repository.findByHotelPeriod(input.hotelId, input.periodStart, input.periodEnd);
    let batch = await existing();
    if (!batch) {
      try {
        batch = await this.buildBatch(input, null) ?? await existing();
      } catch (error) {
        batch = await existing();
        if (!batch) throw error;
      }
    }
    if (!batch?.automatic) return batch;
    if (batch.status === SettlementBatchStatus.DRAFT) {
      batch = await this.transitionAutomaticBatch(batch, SettlementBatchStatus.APPROVED, {
        approvedBy: adminId ?? undefined,
        eventNote: adminId
          ? 'Quản trị viên đã chạy đối soát ngay.'
          : 'Hệ thống tự duyệt bảng kê theo lịch đối soát.',
      }, adminId);
    }
    if (batch.status !== SettlementBatchStatus.APPROVED) return batch;

    try {
      return await this.queuePayout(batch, batch.revision, adminId);
    } catch (error) {
      if (!(error instanceof ConflictException || error instanceof ServiceUnavailableException)) throw error;
      return this.transitionAutomaticBatch(batch, SettlementBatchStatus.FAILED, {
        transferMode: SettlementTransferMode.PAYOS,
        failureReason: error.message,
      }, adminId);
    }
  }

  private async transitionAutomaticBatch(
    batch: SettlementBatchWithItems,
    status: SettlementBatchStatus.APPROVED | SettlementBatchStatus.FAILED,
    data: Pick<SettlementTransition, 'approvedBy' | 'eventNote' | 'transferMode' | 'failureReason'>,
    adminId: string | null,
  ): Promise<SettlementBatchWithItems> {
    try {
      return await this.transition(batch.id, batch.status, status, { ...data, expectedRevision: batch.revision }, adminId);
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      const latest = await this.findById(batch.id);
      if (latest.status === batch.status) throw error;
      return latest;
    }
  }

  private async buildBatch(
    input: CreateSettlementBatchRequest, actorId: string | null,
  ): Promise<SettlementBatchWithItems | null> {
    this.assertPeriod(input);
    const [destination, candidates] = await Promise.all([
      actorId === null
        ? this.hotelsService.getSettlementDestination(input.hotelId, true)
        : this.hotelsService.getSettlementDestination(input.hotelId),
      this.repository.findEligibleBookings(
        input.hotelId,
        input.periodStart,
        input.periodEnd,
      ),
    ]);
    const prepared = this.assembleBatch(input, actorId, destination, candidates);
    return prepared ? this.repository.createBatch(prepared.batch, prepared.items) : null;
  }

  private assertPeriod(input: SettlementPeriodRequest): void {
    if (input.periodEnd < input.periodStart) {
      throw new BadRequestException('periodEnd must be on or after periodStart.');
    }
  }

  private assembleBatch(
    input: CreateSettlementBatchRequest, actorId: string | null,
    destination: SettlementDestination, candidates: BookingEntity[],
  ): PreparedSettlement | null {
    const now = Date.now();
    const bookings = candidates.filter((booking) =>
      hasReachedCheckout(booking.checkOutDate, destination.checkOutTime, now),
    );
    if (bookings.length === 0) return null;
    const currencies = new Set(bookings.map((booking) => booking.currency));
    if (currencies.size !== 1) {
      throw new ConflictException('A settlement batch cannot contain multiple currencies.');
    }

    const items = bookings.map((booking) => this.toItem(booking));
    const grossAmount = this.roundMoney(
      items.reduce((sum, item) => sum + Number(item.grossAmount), 0),
    );
    const commissionAmount = this.roundMoney(
      items.reduce((sum, item) => sum + Number(item.commissionAmount), 0),
    );
    const batch: SettlementBatchData = {
      createdBy: actorId,
      ...(actorId === null ? { automatic: true } : {}),
      hotelId: destination.hotelId,
      hotelNameSnapshot: destination.hotelName,
      ownerUserId: destination.ownerUserId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      currency: bookings[0].currency,
      bookingCount: bookings.length,
      grossAmount,
      commissionAmount,
      adjustmentAmount: 0,
      netAmount: this.roundMoney(grossAmount - commissionAmount),
      bankNameSnapshot: destination.bankName,
      payoutBankBin: destination.bankBin ?? null,
      bankAccountNumberSnapshot: destination.bankAccountNumber,
      bankAccountHolderSnapshot: destination.bankAccountHolder,
    };
    return { batch, items };
  }

  async approve(id: string, adminUserId: string): Promise<SettlementBatchWithItems> {
    return this.transition(id, SettlementBatchStatus.DRAFT, SettlementBatchStatus.APPROVED, {
      approvedBy: adminUserId,
    }, adminUserId);
  }

  async start(id: string, adminUserId: string): Promise<SettlementBatchWithItems> {
    const current = await this.findById(id);
    if (current.transferMode !== SettlementTransferMode.MANUAL ||
      current.status !== SettlementBatchStatus.FAILED || !current.processingAt) {
      throw new ConflictException('Only a previously started manual settlement can retry a manual payout.');
    }
    await this.assertLivePayments(current);
    const hotel = await this.hotelsService.findById(current.hotelId);
    if (!this.hasReachedAllCheckouts(current, hotel.checkOutTime)) {
      throw new ConflictException(CHECKOUT_PENDING);
    }
    return this.transition(id, current.status, SettlementBatchStatus.PROCESSING, {
      eventNote: 'Đang chờ chuyển khoản thủ công cho khách sạn.',
      expectedRevision: current.revision,
    }, adminUserId);
  }

  async confirm(
    id: string,
    transferReference: string,
    adminUserId: string,
  ): Promise<SettlementBatchWithItems> {
    const current = await this.findById(id);
    if (current.transferMode !== SettlementTransferMode.MANUAL) {
      throw new ConflictException(
        'Only manual payouts can be confirmed using a bank transfer reference.',
      );
    }
    await this.assertLivePayments(current);
    return this.transition(
      id,
      SettlementBatchStatus.PROCESSING,
      SettlementBatchStatus.PAID,
      { transferReference, expectedRevision: current.revision },
      adminUserId,
    );
  }

  async fail(id: string, reason: string, adminUserId: string): Promise<SettlementBatchWithItems> {
    const current = await this.findById(id);
    if (current.transferMode !== SettlementTransferMode.MANUAL) {
      throw new ConflictException(
        'Only manual payouts can be marked failed by an admin.',
      );
    }
    return this.transition(
      id,
      SettlementBatchStatus.PROCESSING,
      SettlementBatchStatus.FAILED,
      { failureReason: reason, expectedRevision: current.revision },
      adminUserId,
    );
  }

  private async assertLivePayments(batch: SettlementBatchWithItems): Promise<void> {
    const bookingIds = batch.items.map((item) => item.bookingId);
    if (!bookingIds.length || await this.repository.countLivePayments(bookingIds) !== bookingIds.length) {
      throw new ConflictException('Test payments cannot enter a real hotel settlement.');
    }
  }

  private async transition(
    id: string,
    expectedStatus: SettlementBatchStatus,
    nextStatus: SettlementBatchStatus,
    data: Omit<SettlementTransition, 'id' | 'expectedStatus' | 'nextStatus' | 'actorUserId'> = {},
    actorUserId: string | null,
  ): Promise<SettlementBatchWithItems> {
    const result = await this.repository.transition({
      id,
      expectedStatus,
      nextStatus,
      actorUserId,
      ...data,
    });
    if (!result) throw new NotFoundException('Settlement batch not found.');
    return result;
  }

  private toItem(booking: BookingEntity): SettlementItemData {
    const gross = this.roundMoney(booking.amount);
    const calculatedCommission = (gross * booking.appliedCommissionRate) / 100;
    const commission = booking.currency === 'VND' ? Math.round(calculatedCommission) : this.roundMoney(calculatedCommission);
    return {
      bookingId: booking.id,
      bookingCodeSnapshot: booking.bookingCode,
      checkOutDateSnapshot: booking.checkOutDate,
      paymentReferenceSnapshot: booking.paymentTransactionId,
      currencySnapshot: booking.currency,
      grossAmount: gross.toFixed(2),
      commissionRateSnapshot: booking.appliedCommissionRate.toFixed(2),
      commissionAmount: commission.toFixed(2),
      netAmount: this.roundMoney(gross - commission).toFixed(2),
    };
  }

  private roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }
}
