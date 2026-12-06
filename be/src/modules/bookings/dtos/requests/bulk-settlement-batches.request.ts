import { Type } from 'class-transformer';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsIn, IsUUID, Matches, ValidateIf, ValidateNested } from 'class-validator';
import { SettlementPeriodRequest } from './create-settlement-batch.request';

const previewVersionPattern = /^[a-f0-9]{64}$/;

export class PreviewSettlementBatchesRequest extends SettlementPeriodRequest {
  @IsIn(['SELECTED', 'ALL'])
  scope: 'SELECTED' | 'ALL';

  @ValidateIf((input: PreviewSettlementBatchesRequest) => input.scope === 'SELECTED')
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  hotelIds?: string[];
}

class ConfirmSettlementPreviewRequest {
  @IsUUID('4')
  hotelId: string;

  @Matches(previewVersionPattern)
  version: string;
}

export class PreviewSettlementDetailsRequest extends SettlementPeriodRequest {
  @Matches(previewVersionPattern)
  version: string;
}

export class CreateSettlementBatchesRequest extends SettlementPeriodRequest {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique((entry: ConfirmSettlementPreviewRequest | null) => entry?.hotelId)
  @ValidateNested({ each: true })
  @Type(() => ConfirmSettlementPreviewRequest)
  hotels: ConfirmSettlementPreviewRequest[];
}
