import { RoomOperationalStatus, RoomEntity } from '../entities/room.entity';

export const ROOM_REPOSITORY = Symbol('ROOM_REPOSITORY');

export type RoomSortField =
  'roomNumber' | 'maxOccupancy' | 'pricePerNight' | 'createdAt' | 'updatedAt';

export interface RoomWithAmenityIds {
  room: RoomEntity;
  amenityIds: string[];
  roomImageId?: string | null;
}

export interface RoomPage {
  items: RoomWithAmenityIds[];
  total: number;
}

export interface HotelRoomSummaryData {
  hotelId: string;
  minPricePerNight: number | null;
  amenityIds: string[];
}

export interface FindRoomsOptions {
  page: number;
  limit: number;
  search?: string;
  matchingHotelIds?: string[];
  hotelId?: string;
  hotelIds?: string[];
  roomType?: string;
  operationalStatus?: RoomOperationalStatus;
  sortBy: RoomSortField;
  sortOrder: 'ASC' | 'DESC';
}

export interface CreateRoomData {
  hotelId: string;
  roomNumber: string;
  maxOccupancy: number;
  areaM2: number | null;
  pricePerNight: number;
  currency: string;
  description: string | null;
  operationalStatus: RoomOperationalStatus;
  roomType: string;
}

export interface CreateRoomBatchData extends Omit<CreateRoomData, 'roomNumber'> {
  roomNumbers: string[];
  guestPolicy: { maxChildren: number; adultAgeFrom: number };
}

export interface RoomRepository {
  findBookableByHotel(hotelId?: string): Promise<RoomEntity[]>;
  findById(id: string): Promise<RoomWithAmenityIds | null>;
  findByIds(ids: string[]): Promise<RoomEntity[]>;
  findByHotelAndNumber(
    hotelId: string,
    roomNumber: string,
  ): Promise<RoomEntity | null>;
  findPage(options: FindRoomsOptions): Promise<RoomPage>;
  findHotelSummaries?(hotelIds: string[]): Promise<HotelRoomSummaryData[]>;
  create(
    data: CreateRoomData,
    amenityIds: string[],
  ): Promise<RoomWithAmenityIds>;
  createBatch(data: CreateRoomBatchData, amenityIds: string[]): Promise<RoomWithAmenityIds[]>;
  copyBatch(
    sourceRoomId: string,
    hotelId: string,
    roomType: string,
    roomNumbers: string[],
    operationalStatus: RoomOperationalStatus,
  ): Promise<RoomWithAmenityIds[]>;
  save(room: RoomEntity, amenityIds?: string[]): Promise<RoomWithAmenityIds>;
  delete(room: RoomEntity): Promise<void>;
}
