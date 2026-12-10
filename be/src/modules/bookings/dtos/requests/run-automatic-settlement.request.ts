import { IsUUID } from 'class-validator';

export class RunAutomaticSettlementRequest {
  @IsUUID('4')
  hotelId: string;
}
