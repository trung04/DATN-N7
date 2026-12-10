import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { RoutingProfile } from '../../types/itinerary-routing-summary';

export class RoutePreviewStopRequest {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(140)
  stopOrder: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;
}

export class RoutePreviewDayRequest {
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;

  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => RoutePreviewStopRequest)
  stops: RoutePreviewStopRequest[] = [];
}

export class RoutePreviewRequest {
  @IsOptional()
  @IsEnum({ driving: 'driving', walking: 'walking', cycling: 'cycling' })
  profile: RoutingProfile = 'driving';

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(14)
  @ValidateNested({ each: true })
  @Type(() => RoutePreviewDayRequest)
  days: RoutePreviewDayRequest[] = [];
}
