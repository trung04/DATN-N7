import { IsBoolean, IsOptional } from 'class-validator';

export class ShareItineraryRequest {
  @IsOptional()
  @IsBoolean()
  regenerate?: boolean;
}
