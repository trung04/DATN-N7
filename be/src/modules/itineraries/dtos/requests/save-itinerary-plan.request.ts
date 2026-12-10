import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsTimeZone,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ItineraryStatus } from '../../entities/itinerary.entity';
import type { ItineraryRoutingSummary } from '../../types/itinerary-routing-summary';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const uppercase = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export class PlanActivityItemRequest {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  activityOrder: number;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsISO8601({ strict: true })
  startTime: string;

  @IsISO8601({ strict: true })
  endTime: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999_999.99)
  estimatedCost?: number | null;

  @IsOptional()
  @Transform(uppercase)
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter code' })
  currency = 'VND';
}

export class PlanStopoverItemRequest {
  @IsOptional()
  @IsUUID('4')
  placeId?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  customName?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  customAddress?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(140)
  stopOrder: number;

  @IsISO8601({ strict: true })
  arrivalTime: string;

  @IsISO8601({ strict: true })
  departureTime: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => PlanActivityItemRequest)
  activities: PlanActivityItemRequest[] = [];
}

export class SaveItineraryPlanRequest {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  destinationCity: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate: string;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate: string;

  @IsOptional()
  @IsTimeZone()
  timezone = 'Asia/Ho_Chi_Minh';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  adultCount = 1;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  childCount = 0;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999_999.99)
  budget?: number | null;

  @IsOptional()
  @Transform(uppercase)
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter code' })
  currency = 'VND';

  @IsOptional()
  @IsEnum(ItineraryStatus)
  status: ItineraryStatus = ItineraryStatus.SAVED;

  @IsOptional()
  @IsBoolean()
  isAiGenerated?: boolean;

  @IsOptional()
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsObject()
  routingSummary?: ItineraryRoutingSummary | null;

  @IsArray()
  @ArrayMaxSize(140)
  @ValidateNested({ each: true })
  @Type(() => PlanStopoverItemRequest)
  stopovers: PlanStopoverItemRequest[] = [];
}
