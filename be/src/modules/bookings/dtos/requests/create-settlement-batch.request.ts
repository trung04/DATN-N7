import { IsDateString, IsUUID, Matches } from 'class-validator';

export class SettlementPeriodRequest {
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodStart: string;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  periodEnd: string;
}

export class CreateSettlementBatchRequest extends SettlementPeriodRequest {
  @IsUUID('4')
  hotelId: string;
}
