import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RecommendationInteractionRequest {
  @IsUUID('4')
  placeId: string;

  @IsEnum({ VIEW: 'view', FAVORITE: 'favorite' })
  action: 'view' | 'favorite';
}

export class RecommendTravelRequest {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  query: string;

  @IsBoolean()
  usePreferences = false;
}

export class PlanTravelRequest {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  city: string;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate: string;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate: string;

  @IsInt()
  @Min(1)
  @Max(100)
  adults: number;

  @IsInt()
  @Min(0)
  @Max(99)
  children: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(999_999_999_999.99)
  budget: number;

  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  interests: string[];

  @Transform(trim)
  @IsString()
  @MaxLength(120)
  style: string;

  @Transform(trim)
  @IsString()
  @MaxLength(1800)
  note: string;
}

export enum TravelChatIntentDto {
  RECOMMENDATION = 'recommendation',
  TRIP_PLANNING = 'trip_planning',
}

export class ExploreChatRequest {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  city?: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  message: string;

  @IsOptional()
  @IsEnum({ search: 'search', recommendation: 'recommendation' })
  mode?: 'search' | 'recommendation';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(128)
  conversationId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  preferences?: string[];
}

export class CurrentTripDraftStopRequest {
  @IsUUID('4')
  placeId: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(35)
  start: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(35)
  end: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class ExploreRecommendationsRequest {
  @IsOptional()
  @Matches(/^[A-Z0-9_-]{1,50}$/)
  categoryCode?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('4', { each: true })
  excludePlaceIds?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  query?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  preferences?: string[];
}

export class CurrentTripDraftRequest {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate: string;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  adults: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(99)
  children: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999_999.99)
  budget?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1800)
  note?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  interests?: string[];

  @IsArray()
  @ArrayMaxSize(140)
  @ValidateNested({ each: true })
  @Type(() => CurrentTripDraftStopRequest)
  stops: CurrentTripDraftStopRequest[] = [];
}

export class ChatActionValues {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUUID('4', { each: true })
  selectedIds?: string[];

  @IsOptional()
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
  start?: string;

  @IsOptional()
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
  end?: string;

  @IsOptional()
  @IsDateString()
  @MaxLength(10)
  date?: string;
}

export class ChatTravelRequest {
  @IsOptional()
  @IsUUID('4')
  actionId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChatActionValues)
  actionValues?: ChatActionValues;

  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  message: string;

  @IsEnum(TravelChatIntentDto)
  intent: TravelChatIntentDto;

  @IsBoolean()
  usePreferences = false;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  preferences?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(128)
  conversationId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(128)
  draftId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion?: number;

  @IsOptional()
  @IsBoolean()
  syncSnapshot?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => CurrentTripDraftRequest)
  currentDraft?: CurrentTripDraftRequest;

  @IsOptional()
  @ValidateNested()
  @Type(() => PlanTravelRequest)
  planner?: PlanTravelRequest;
}
