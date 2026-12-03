import { ApiProperty, IntersectionType, OmitType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsDefined, IsNotEmpty, IsObject, IsString, MaxLength, ValidateNested } from 'class-validator';
import { CreateRoomRequest } from './create-room.request';
import { UpsertRoomGuestPolicyRequest } from './upsert-room-guest-policy.request';

export const ROOM_BATCH_LIMIT = 50;

class BatchGuestPolicyRequest extends PickType(UpsertRoomGuestPolicyRequest, [
  'maxAdults', 'maxChildren', 'adultAgeFrom',
] as const) {}

export class RoomNumbersRequest {
  @ApiProperty({ type: [String], minItems: 1, maxItems: ROOM_BATCH_LIMIT, uniqueItems: true })
  @Transform(({ value }: { value: unknown }) => Array.isArray(value)
    ? value.map((item: unknown) => typeof item === 'string' ? item.trim().toUpperCase() : item)
    : value)
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(ROOM_BATCH_LIMIT)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(30, { each: true })
  roomNumbers: string[];
}

export class CopyRoomsRequest extends IntersectionType(
  RoomNumbersRequest, PickType(CreateRoomRequest, ['hotelId', 'operationalStatus', 'roomType'] as const),
) {}

export class CreateRoomsBatchRequest extends IntersectionType(
  RoomNumbersRequest, OmitType(CreateRoomRequest, ['roomNumber', 'maxOccupancy'] as const),
) {
  @ApiProperty({ type: BatchGuestPolicyRequest })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => BatchGuestPolicyRequest)
  guestPolicy: BatchGuestPolicyRequest;
}

export class RoomGroupConfigurationRequest extends PickType(CreateRoomsBatchRequest, [
  'areaM2', 'pricePerNight', 'currency', 'description', 'amenityIds', 'guestPolicy',
] as const) {}
