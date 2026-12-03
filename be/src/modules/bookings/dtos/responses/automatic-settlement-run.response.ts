import { ApiProperty } from '@nestjs/swagger';
import { SettlementBatchStatus } from '../../entities/settlement-batch.entity';

export class AutomaticSettlementRunResponse {
  hotelId: string;
  periodStart: string;
  periodEnd: string;

  @ApiProperty({ type: String, nullable: true })
  batchId: string | null;

  @ApiProperty({ type: Boolean, nullable: true })
  automatic: boolean | null;

  @ApiProperty({ enum: SettlementBatchStatus, nullable: true })
  status: SettlementBatchStatus | null;

  bookingCount: number;

  @ApiProperty({ type: String, nullable: true })
  failureReason: string | null;
}
