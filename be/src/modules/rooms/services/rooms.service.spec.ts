import type { Repository } from 'typeorm';
import { AmenitiesService } from '../../amenities/services/amenities.service';
import { HotelsService } from '../../hotels/services/hotels.service';
import { UserRole } from '../../users/entities/user.entity';
import { AmenityEntity } from '../../amenities/entities/amenity.entity';
import { RoomGuestPolicyEntity } from '../entities/room-guest-policy.entity';
import { RoomOperationalStatus, RoomEntity } from '../entities/room.entity';
import {
  EmptyRoomUpdateException,
  RoomNotFoundException,
  RoomNumberConflictException,
} from '../exceptions/room.exceptions';
import { RoomRepository } from '../interfaces/room.repository.interface';
import { RoomsService } from './rooms.service';

const room = (overrides: Partial<RoomEntity> = {}): RoomEntity =>
  Object.assign(new RoomEntity(), {
    id: '11111111-1111-4111-8111-111111111111',
    hotelId: '22222222-2222-4222-8222-222222222222',
    roomNumber: 'A101',
    maxOccupancy: 2,
    areaM2: null,
    pricePerNight: 750000,
    currency: 'VND',
    description: null,
    operationalStatus: RoomOperationalStatus.AVAILABLE,
    roomType: 'DELUXE',
    createdAt: new Date('2026-11-03T00:00:00.000Z'),
    updatedAt: new Date('2026-11-03T00:00:00.000Z'),
    ...overrides,
  });

const amenity = (): AmenityEntity =>
  Object.assign(new AmenityEntity(), {
    id: '33333333-3333-4333-8333-333333333333',
    code: 'FREE_WIFI',
    name: 'Free Wi-Fi',
    createdAt: new Date('2026-11-03T00:00:00.000Z'),
    updatedAt: new Date('2026-11-03T00:00:00.000Z'),
  });

const ownerActor = {
  id: '99999999-9999-4999-8999-999999999999',
  role: UserRole.HOTEL_OWNER,
};

describe('RoomsService', () => {
  let repository: jest.Mocked<RoomRepository>;
  let amenitiesService: jest.Mocked<Pick<AmenitiesService, 'findByIdsForHotel'>>;
  let hotelsService: jest.Mocked<
    Pick<HotelsService, 'assertActive' | 'assertManagedBy'>
  >;
  let service: RoomsService;
  let createRoom: jest.MockedFunction<RoomRepository['create']>;
  let deleteRoom: jest.MockedFunction<RoomRepository['delete']>;

  beforeEach(() => {
    createRoom = jest.fn();
    deleteRoom = jest.fn();
    repository = {
      findById: jest.fn(),
      findByIds: jest.fn(),
      findByHotelAndNumber: jest.fn(),
      findPage: jest.fn(),
      create: createRoom,
      save: jest.fn(),
      delete: deleteRoom,
    };
    amenitiesService = { findByIdsForHotel: jest.fn() };
    hotelsService = { assertActive: jest.fn(), assertManagedBy: jest.fn() };
    service = new RoomsService(
      repository,
      amenitiesService as unknown as AmenitiesService,
      hotelsService as unknown as HotelsService,
    );
  });

  it('creates a room with validated amenities', async () => {
    const saved = room();
    const wifi = amenity();
    repository.findByHotelAndNumber.mockResolvedValue(null);
    amenitiesService.findByIdsForHotel.mockResolvedValue([wifi]);
    repository.create.mockResolvedValue({
      room: saved,
      amenityIds: [wifi.id],
    });

    await expect(
      service.create(
        {
          hotelId: saved.hotelId,
          roomNumber: ' a101 ',
          maxOccupancy: 2,
          areaM2: 28.5,
          pricePerNight: 750000,
          currency: 'vnd',
          operationalStatus: RoomOperationalStatus.AVAILABLE,
          roomType: ' DELUXE ',
          amenityIds: [wifi.id],
        },
        ownerActor,
      ),
    ).resolves.toEqual({ room: saved, amenities: [wifi] });
    expect(createRoom).toHaveBeenCalledWith(
      expect.objectContaining({
        roomNumber: 'A101',
        areaM2: 28.5,
        currency: 'VND',
        roomType: 'DELUXE',
      }),
      [wifi.id],
    );
  });

  it('saves the age threshold and clears a legacy child surcharge', async () => {
    const current = Object.assign(new RoomGuestPolicyEntity(), {
      hotelId: room().hotelId, roomType: 'DELUXE', maxAdults: 2, maxChildren: 1,
      adultAgeFrom: 12, freeChildMaxAge: 11, childSurchargePerNight: 100_000,
    });
    const builder = {
      where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(current),
    };
    const save = jest.fn((policy: RoomGuestPolicyEntity) => Promise.resolve(policy));
    const guestPolicies = {
      manager: { query: jest.fn().mockResolvedValue([{ exists: true }]) },
      createQueryBuilder: jest.fn().mockReturnValue(builder), save,
    };
    const rooms = new RoomsService(repository, amenitiesService as unknown as AmenitiesService,
      hotelsService as unknown as HotelsService,
      guestPolicies as unknown as Repository<RoomGuestPolicyEntity>);

    await rooms.saveGuestPolicy({
      hotelId: current.hotelId, roomType: current.roomType, maxAdults: 2, maxChildren: 1, adultAgeFrom: 8,
    }, ownerActor);

    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      adultAgeFrom: 8, freeChildMaxAge: 7, childSurchargePerNight: 0,
    }));
  });

  it('rejects a duplicate room number in the same hotel', async () => {
    const existing = room();
    repository.findByHotelAndNumber.mockResolvedValue(existing);

    await expect(
      service.create(
        {
          hotelId: existing.hotelId,
          roomNumber: existing.roomNumber,
          maxOccupancy: 2,
          pricePerNight: 750000,
          currency: 'VND',
          operationalStatus: RoomOperationalStatus.AVAILABLE,
          roomType: 'DELUXE',
          amenityIds: [],
        },
        ownerActor,
      ),
    ).rejects.toBeInstanceOf(RoomNumberConflictException);
  });

  it('updates, preserves, and clears the room area on PATCH', async () => {
    const existing = room({ areaM2: 24 });
    repository.findById.mockResolvedValue({ room: existing, amenityIds: [] });
    amenitiesService.findByIdsForHotel.mockResolvedValue([]);
    repository.save.mockImplementation(async (updated) => ({ room: updated, amenityIds: [] }));

    await expect(service.update(existing.id, { areaM2: 28.5 }, ownerActor))
      .resolves.toMatchObject({ room: { areaM2: 28.5 } });
    await expect(service.update(existing.id, { description: 'Updated' }, ownerActor))
      .resolves.toMatchObject({ room: { areaM2: 28.5 } });
    await expect(service.update(existing.id, { areaM2: null }, ownerActor))
      .resolves.toMatchObject({ room: { areaM2: null } });
  });

  it('rejects an empty update', async () => {
    await expect(
      service.update(room().id, {}, ownerActor),
    ).rejects.toBeInstanceOf(EmptyRoomUpdateException);
  });

  it('returns not found for an unknown room', async () => {
    repository.findById.mockResolvedValue(null);

    await expect(service.findById(room().id)).rejects.toBeInstanceOf(
      RoomNotFoundException,
    );
  });

  it('returns rooms in the requested order', async () => {
    const first = room();
    const second = room({ id: '44444444-4444-4444-8444-444444444444' });
    repository.findByIds.mockResolvedValue([second, first]);

    await expect(
      service.findEntitiesByIds([first.id, second.id]),
    ).resolves.toEqual([first, second]);
  });

  it('deletes a room and its owned amenity links', async () => {
    const existing = room();
    repository.findById.mockResolvedValue({ room: existing, amenityIds: [] });

    await service.delete(existing.id, ownerActor);

    expect(deleteRoom).toHaveBeenCalledWith(existing);
  });
});
