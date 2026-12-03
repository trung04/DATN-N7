import type { RoomEntity } from '../entities/room.entity';
import type { RoomImageEntity } from '../entities/room-image.entity';
export const ROOM_IMAGE_REPOSITORY = Symbol('ROOM_IMAGE_REPOSITORY');
export interface CreateRoomImageData {
  id: string;
  roomId: string;
  objectKey: string;
  contentType: string;
  byteSize: number;
  width: number;
  height: number;
}
export interface RoomImageUploadBatch {
  imageIds: string[];
  objectPrefix: string;
}
export interface RoomImageRepository {
  room(roomId: string): Promise<RoomEntity | null>;
  list(roomId: string): Promise<RoomImageEntity[]>;
  find(roomId: string, imageId: string): Promise<RoomImageEntity | null>;
  create(data: CreateRoomImageData): Promise<RoomImageEntity>;
  findUploadedBatch(
    roomId: string,
    batch: RoomImageUploadBatch,
  ): Promise<RoomImageEntity[] | null>;
  createBatch(
    roomId: string,
    images: CreateRoomImageData[],
    batch: RoomImageUploadBatch,
    primaryIndex?: number,
  ): Promise<{ images: RoomImageEntity[]; replayed: boolean }>;
  delete(
    roomId: string,
    imageId: string,
  ): Promise<{ objectKey?: string } | null>;
  makePrimary(roomId: string, imageId: string): Promise<RoomImageEntity | null>;
}
