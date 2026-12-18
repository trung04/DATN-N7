import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter';
import { configureHttpApplication } from '../src/common/http/configure-http-application';
import { AmenityEntity } from '../src/modules/amenities/entities/amenity.entity';
import { RoomsController } from '../src/modules/rooms/controllers/rooms.controller';
import {
  RoomOperationalStatus,
  RoomEntity,
} from '../src/modules/rooms/entities/room.entity';
import { RoomNotFoundException } from '../src/modules/rooms/exceptions/room.exceptions';
import { RoomsService } from '../src/modules/rooms/services/rooms.service';

const roomId = '11111111-1111-4111-8111-111111111111';
const hotelId = '22222222-2222-4222-8222-222222222222';
const amenityId = '33333333-3333-4333-8333-333333333333';
const room = Object.assign(new RoomEntity(), {
  id: roomId,
  hotelId,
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
});
const amenity = Object.assign(new AmenityEntity(), {
  id: amenityId,
  code: 'FREE_WIFI',
  name: 'Free Wi-Fi',
  createdAt: new Date('2026-11-03T00:00:00.000Z'),
  updatedAt: new Date('2026-11-03T00:00:00.000Z'),
});

describe('Rooms API (e2e)', () => {
  let app: INestApplication<App>;
  const service = {
    create: jest.fn(),
    createBatch: jest.fn(),
    copyBatch: jest.fn(),
    findPage: jest.fn(),
    findHotelSummaries: jest.fn(),
    findById: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    saveGuestPolicy: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [RoomsController],
      providers: [{ provide: RoomsService, useValue: service }],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureHttpApplication(app);
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('accepts a custom adult age with only the new guest policy fields', async () => {
    const guestPolicy = { hotelId, roomType: 'DELUXE', maxAdults: 2, maxChildren: 1, adultAgeFrom: 14 };
    service.saveGuestPolicy.mockResolvedValue({
      ...guestPolicy, id: roomId, freeChildMaxAge: 11, childSurchargePerNight: 100000,
      createdAt: room.createdAt, updatedAt: room.updatedAt,
    });

    await request(app.getHttpServer()).put('/api/v1/rooms/guest-policies')
      .send(guestPolicy).expect(200).expect(({ body }) => {
        expect(body).toMatchObject({ ...guestPolicy, childSurchargePerNight: 0 });
      });
    expect(service.saveGuestPolicy).toHaveBeenCalledWith(expect.objectContaining(guestPolicy), undefined);

    await request(app.getHttpServer()).put('/api/v1/rooms/guest-policies')
      .send({ ...guestPolicy, adultAgeFrom: 19 }).expect(400);
  });

  it('creates a room with area and amenities and returns its location', async () => {
    const roomWithArea = Object.assign(new RoomEntity(), room, { areaM2: 28.5 });
    service.create.mockResolvedValue({ room: roomWithArea, amenities: [amenity] });

    await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({
        hotelId,
        roomNumber: 'a101',
        maxOccupancy: 2,
        areaM2: 28.5,
        pricePerNight: 750000,
        roomType: 'DELUXE',
        amenityIds: [amenityId],
      })
      .expect(201)
      .expect('Location', `/api/v1/rooms/${roomId}`)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          id: roomId,
          roomNumber: 'A101',
          areaM2: 28.5,
          amenities: [{ id: amenityId, code: 'FREE_WIFI' }],
        });
      });
    expect(service.create).toHaveBeenCalledWith(expect.objectContaining({ areaM2: 28.5 }), undefined);
  });

  it('accepts multiple room numbers and the shared policy when creating a type', async () => {
    service.createBatch.mockResolvedValue([{ room, amenities: [] }]);
    await request(app.getHttpServer()).post('/api/v1/rooms/batches').send({
      hotelId, roomType: 'New suite', roomNumbers: [' a101 ', 'a102'], pricePerNight: 750000,
      guestPolicy: { maxAdults: 2, maxChildren: 1, adultAgeFrom: 14 },
    }).expect(201).expect('Location', `/api/v1/rooms/${roomId}`);
    expect(service.createBatch).toHaveBeenCalledWith(expect.objectContaining({
      roomNumbers: ['A101', 'A102'], amenityIds: [], operationalStatus: RoomOperationalStatus.AVAILABLE,
      guestPolicy: expect.objectContaining({ maxAdults: 2, maxChildren: 1, adultAgeFrom: 14 }),
    }), undefined);
  });

  it('accepts a room template and rejects repeated codes before copying', async () => {
    service.copyBatch.mockResolvedValue([{ room, amenities: [], roomImageId: 'cover' }]);
    await request(app.getHttpServer()).post(`/api/v1/rooms/${roomId}/copies`)
      .send({ hotelId, roomType: 'DELUXE', roomNumbers: ['A101', ' a101 '] }).expect(400);
    expect(service.copyBatch).not.toHaveBeenCalled();
    await request(app.getHttpServer()).post(`/api/v1/rooms/${roomId}/copies`)
      .send({ hotelId, roomType: 'DELUXE', roomNumbers: [' a102 '] }).expect(201)
      .expect(({ body }) => expect(body).toMatchObject([{ imageUrl: `/api/v1/rooms/${roomId}/images/cover/file` }]));
    expect(service.copyBatch).toHaveBeenCalledWith(roomId, expect.objectContaining({
      hotelId, roomType: 'DELUXE', roomNumbers: ['A102'], operationalStatus: RoomOperationalStatus.AVAILABLE,
    }), undefined);
  });

  it('returns null for an unknown area and accepts null to clear a recorded area', async () => {
    service.findById.mockResolvedValue({ room, amenities: [amenity] });
    service.update.mockResolvedValue({ room, amenities: [amenity] });

    await request(app.getHttpServer()).get(`/api/v1/rooms/${roomId}`)
      .expect(200).expect(({ body }) => expect(body.areaM2).toBeNull());
    await request(app.getHttpServer()).patch(`/api/v1/rooms/${roomId}`)
      .send({ areaM2: null }).expect(200).expect(({ body }) => expect(body.areaM2).toBeNull());
    expect(service.update).toHaveBeenCalledWith(roomId, expect.objectContaining({ areaM2: null }), undefined);
  });

  it.each([0, -2, 28.125, 1_000_000, '28.5'])('rejects invalid room area %p', async (areaM2) => {
    await request(app.getHttpServer()).patch(`/api/v1/rooms/${roomId}`)
      .send({ areaM2 }).expect(400);
    expect(service.update).not.toHaveBeenCalled();
  });

  it('rejects invalid room data using problem details', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({ hotelId, roomNumber: '', maxOccupancy: 0 })
      .expect(400)
      .expect('Content-Type', /application\/problem\+json/)
      .expect(({ body }) => {
        expect(body.code).toBe('VALIDATION_FAILED');
      });
  });

  it('maps a missing room to 404 problem details', async () => {
    service.findById.mockRejectedValue(new RoomNotFoundException(roomId));

    await request(app.getHttpServer())
      .get(`/api/v1/rooms/${roomId}`)
      .expect(404)
      .expect('Content-Type', /application\/problem\+json/)
      .expect(({ body }) => {
        expect(body.code).toBe('ROOM_NOT_FOUND');
      });
  });

  it('lists batch hotel room summaries and validates hotelIds', async () => {
    service.findHotelSummaries.mockResolvedValue([
      { hotelId, minPricePerNight: 750_000, amenities: ['Free Wi-Fi'] },
    ]);

    await request(app.getHttpServer())
      .get(`/api/v1/rooms/summaries?hotelIds=${hotelId}`)
      .expect(200)
      .expect([
        { hotelId, minPricePerNight: 750_000, amenities: ['Free Wi-Fi'] },
      ]);

    expect(service.findHotelSummaries).toHaveBeenCalledWith([hotelId]);

    await request(app.getHttpServer())
      .get('/api/v1/rooms/summaries?hotelIds=not-a-uuid')
      .expect(400);
  });
});
