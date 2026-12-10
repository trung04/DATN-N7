import { ArrayUnique, IsArray, IsBoolean, IsEnum, IsInt, IsUUID, Matches, Max, Min, ValidateIf } from 'class-validator';
import { SettlementFrequency } from '../../entities/automatic-settlement-schedule.entity';

export class AutomaticSettlementCadenceRequest {
  @IsEnum(SettlementFrequency)
  frequency: SettlementFrequency;

  @IsInt()
  @Min(1)
  @Max(31)
  day: number;

  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
  runTime: string;
}

export class UpdateAutomaticSettlementScheduleRequest extends AutomaticSettlementCadenceRequest {
  @IsBoolean()
  enabled: boolean;

  @ValidateIf((request: UpdateAutomaticSettlementScheduleRequest) => request.hotelIds !== null)
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  hotelIds: string[] | null;

  @IsInt()
  @Min(0)
  revision: number;
}
