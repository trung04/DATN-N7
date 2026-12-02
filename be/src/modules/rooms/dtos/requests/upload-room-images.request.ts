import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

export class UploadRoomImagesRequest {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  primaryIndex?: number;
}
