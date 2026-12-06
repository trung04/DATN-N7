import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../authorization/decorators/roles.decorator';
import { UserEntity, UserRole } from '../../users/entities/user.entity';
import { ConfirmSettlementRequest } from '../dtos/requests/confirm-settlement.request';
import { CreateSettlementBatchesRequest, PreviewSettlementBatchesRequest, PreviewSettlementDetailsRequest } from '../dtos/requests/bulk-settlement-batches.request';
import { CreateSettlementBatchRequest } from '../dtos/requests/create-settlement-batch.request';
import { SettlementFailureRequest } from '../dtos/requests/settlement-failure.request';
import { RequestSettlementPayout } from '../dtos/requests/request-settlement-payout.request';
import { SettlementBatchWithItems } from '../interfaces/settlement.repository.interface';
import { SettlementsService } from '../services/settlements.service';

@ApiTags('Settlements')
@Roles(UserRole.ADMIN)
@Controller({ path: 'settlements', version: '1' })
export class SettlementsController {
  constructor(private readonly settlementsService: SettlementsService) {}

  @Get()
  async findPage(
    @Query('hotelId') hotelId?: string,
    @Query('status') status?: string,
  ) {
    const batches = await this.settlementsService.findPage({ hotelId, status });
    return batches.map(settlementBatchResponse);
  }

  @Get('mine')
  @Roles(UserRole.HOTEL_OWNER)
  async findMine(@CurrentUser() user: UserEntity) {
    const batches = await this.settlementsService.findMine(user.id);
    return batches.map(settlementBatchResponse);
  }

  @Post(':id/payout')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  async requestPayout(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: RequestSettlementPayout,
    @CurrentUser() user: UserEntity,
  ) {
    return settlementBatchResponse(await this.settlementsService.requestPayout(id, input.revision, user));
  }

  @Get(':id')
  async findById(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return settlementBatchResponse(await this.settlementsService.findForAdmin(id));
  }

  @Post()
  async create(@Body() input: CreateSettlementBatchRequest, @CurrentUser() user: UserEntity) {
    return settlementBatchResponse(await this.settlementsService.create(input, user.id));
  }

  @Post('bulk-preview')
  @HttpCode(200)
  @ApiOperation({ summary: 'Preview draft settlements for selected hotels or all hotels with candidate bookings' })
  previewBulk(@Body() input: PreviewSettlementBatchesRequest) {
    return this.settlementsService.previewBulk(input);
  }

  @Get('bulk-preview/:hotelId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read the booking breakdown for a hotel in a settlement preview' })
  previewDetails(
    @Param('hotelId', new ParseUUIDPipe({ version: '4' })) hotelId: string,
    @Query() input: PreviewSettlementDetailsRequest,
  ) {
    return this.settlementsService.previewDetails(hotelId, input);
  }

  @Post('bulk')
  @HttpCode(200)
  @ApiOperation({ summary: 'Create confirmed settlement drafts and return an outcome for each hotel' })
  createBulk(@Body() input: CreateSettlementBatchesRequest, @CurrentUser() user: UserEntity) {
    return this.settlementsService.createBulk(input, user.id);
  }

  @Post(':id/approve')
  async approve(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return settlementBatchResponse(await this.settlementsService.approve(id, user.id));
  }

  @Post(':id/start')
  async start(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return settlementBatchResponse(await this.settlementsService.start(id, user.id));
  }

  @Post(':id/confirm')
  async confirm(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: ConfirmSettlementRequest,
    @CurrentUser() user: UserEntity,
  ) {
    return settlementBatchResponse(await this.settlementsService.confirm(id, input.transferReference, user.id));
  }

  @Post(':id/fail')
  async fail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: SettlementFailureRequest,
    @CurrentUser() user: UserEntity,
  ) {
    return settlementBatchResponse(await this.settlementsService.fail(id, input.reason, user.id));
  }
}

export function settlementBatchResponse(batch: SettlementBatchWithItems & { payoutUnavailableReason?: string | null }) {
  return {
    id: batch.id,
    automatic: batch.automatic,
    hotelId: batch.hotelId,
    hotelNameSnapshot: batch.hotelNameSnapshot,
    ownerUserId: batch.ownerUserId,
    periodStart: batch.periodStart,
    periodEnd: batch.periodEnd,
    currency: batch.currency,
    bookingCount: batch.bookingCount,
    grossAmount: batch.grossAmount,
    commissionAmount: batch.commissionAmount,
    adjustmentAmount: batch.adjustmentAmount,
    netAmount: batch.netAmount,
    status: batch.status,
    bankNameSnapshot: batch.bankNameSnapshot,
    bankAccountNumberSnapshot: batch.bankAccountNumberSnapshot,
    bankAccountHolderSnapshot: batch.bankAccountHolderSnapshot,
    approvedBy: batch.approvedBy,
    approvedAt: batch.approvedAt,
    processingAt: batch.processingAt,
    paidAt: batch.paidAt,
    failedAt: batch.failedAt,
    failureReason: batch.failureReason,
    transferReference: batch.transferReference,
    transferMode: batch.transferMode,
    providerTransferId: batch.providerTransferId,
    payoutUnavailableReason: batch.payoutUnavailableReason,
    revision: batch.revision,
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
    events: batch.events,
    items: batch.items.map((item) => ({
      ...item,
      grossAmount: Number(item.grossAmount),
      commissionRateSnapshot: Number(item.commissionRateSnapshot),
      commissionAmount: Number(item.commissionAmount),
      netAmount: Number(item.netAmount),
    })),
  };
}
