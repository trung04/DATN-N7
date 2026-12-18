import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  QueryFailedError,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { RoomAmenityEntity } from '../entities/room-amenity.entity';
import { RoomEntity, RoomOperationalStatus } from '../entities/room.entity';
import {
  RoomNotFoundException,
  RoomNumberConflictException,
  RoomTemplateChangedException,
  RoomTypeConflictException,
} from '../exceptions/room.exceptions';
import type {
  CreateRoomBatchData,
  CreateRoomData,
  FindRoomsOptions,
  HotelRoomSummaryData,
  RoomPage,
  RoomRepository,
  RoomWithAmenityIds,
} from '../interfaces/room.repository.interface';

@Injectable()
export class TypeOrmRoomRepository implements RoomRepository {
  constructor(
    @InjectRepository(RoomEntity)
    private readonly roomRepository: Repository<RoomEntity>,
    @InjectRepository(RoomAmenityEntity)
    private readonly roomAmenityRepository: Repository<RoomAmenityEntity>,
    private readonly dataSource: DataSource,
  ) {}

  findBookableByHotel(hotelId?: string): Promise<RoomEntity[]> {
    return this.roomRepository.find({
      where: {
        ...(hotelId ? { hotelId } : {}),
        operationalStatus: RoomOperationalStatus.AVAILABLE,
      },
      order: { roomNumber: 'ASC', id: 'ASC' },
    });
  }

  async findById(id: string): Promise<RoomWithAmenityIds | null> {
    const room = await this.roomRepository.findOneBy({ id });
    if (!room) return null;
    const amenityIds = await this.findAmenityIds([id]);
    const imageIds = await this.findPrimaryImageIds([id]);
    return {
      room,
      amenityIds: amenityIds.get(id) ?? [],
      roomImageId: imageIds.get(id) ?? null,
    };
  }

  findByIds(ids: string[]): Promise<RoomEntity[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.roomRepository.find({
      where: { id: In(ids) },
      order: { id: 'ASC' },
    });
  }

  findByHotelAndNumber(
    hotelId: string,
    roomNumber: string,
  ): Promise<RoomEntity | null> {
    return this.roomRepository.findOneBy({ hotelId, roomNumber });
  }

  private applyFilters(
    query: SelectQueryBuilder<RoomEntity>,
    options: FindRoomsOptions,
  ): SelectQueryBuilder<RoomEntity> {
    if (options.hotelIds) {
      query.andWhere('room.hotelId IN (:...hotelIds)', { hotelIds: options.hotelIds });
    }
    if (options.search) {
      const escapedSearch = options.search.replace(/[\\%_]/g, '\\$&');
      const hotelMatch = options.matchingHotelIds?.length
        ? ' OR room.hotelId IN (:...matchingHotelIds)'
        : '';
      query.andWhere(
        "(room.roomNumber ILIKE :search ESCAPE '\\' OR room.roomType ILIKE :search ESCAPE '\\'" +
          hotelMatch +
          ')',
        { search: `%${escapedSearch}%`, matchingHotelIds: options.matchingHotelIds },
      );
    }
    if (options.hotelId) {
      query.andWhere('room.hotelId = :hotelId', { hotelId: options.hotelId });
    }
    if (options.roomType) {
      query.andWhere(
        "lower(regexp_replace(btrim(room.roomType), '[[:space:]]+', ' ', 'g')) = lower(:roomType)",
        {
          roomType: options.roomType.trim().replace(/\s+/g, ' '),
        },
      );
    }
    if (options.operationalStatus) {
      query.andWhere('room.operationalStatus = :operationalStatus', {
        operationalStatus: options.operationalStatus,
      });
    }
    return query;
  }

  async findPage(options: FindRoomsOptions): Promise<RoomPage> {
    if (options.hotelIds?.length === 0) return { items: [], total: 0 };

    const sortColumns: Record<FindRoomsOptions['sortBy'], string> = {
      roomNumber: 'room.roomNumber',
      maxOccupancy: 'room.maxOccupancy',
      pricePerNight: 'room.pricePerNight',
      createdAt: 'room.createdAt',
      updatedAt: 'room.updatedAt',
    };
    const offset = (options.page - 1) * options.limit;

    const [countRow, idRows] = await Promise.all([
      this.applyFilters(this.roomRepository.createQueryBuilder('room'), options)
        .select('COUNT(*)::int', 'total')
        .getRawOne<{ total: number }>(),
      this.applyFilters(this.roomRepository.createQueryBuilder('room'), options)
        .select('room.id', 'id')
        .orderBy(sortColumns[options.sortBy], options.sortOrder)
        .addOrderBy('room.id', 'ASC')
        .offset(offset)
        .limit(options.limit)
        .getRawMany<{ id: string }>(),
    ]);

    const total = Number(countRow?.total ?? 0);
    const ids = idRows.map((row) => row.id);
    if (!ids.length) return { items: [], total };

    const [rooms, amenityIdsByRoom, imageIdsByRoom] = await Promise.all([
      this.findByIds(ids),
      this.findAmenityIds(ids),
      this.findPrimaryImageIds(ids),
    ]);
    const byId = new Map(rooms.map((room) => [room.id, room]));
    return {
      items: ids
        .map((id) => byId.get(id))
        .filter((room): room is RoomEntity => Boolean(room))
        .map((room) => ({
          room,
          amenityIds: amenityIdsByRoom.get(room.id) ?? [],
          roomImageId: imageIdsByRoom.get(room.id) ?? null,
        })),
      total,
    };
  }

  async findHotelSummaries(hotelIds: string[]): Promise<HotelRoomSummaryData[]> {
    const uniqueIds = [...new Set(hotelIds)];
    if (!uniqueIds.length) return [];
    const rows = (await this.roomRepository.query(
      `
        SELECT
          r.hotel_id AS "hotelId",
          MIN(r.price_per_night)::float8 AS "minPricePerNight",
          COALESCE(
            array_agg(DISTINCT ra.amenity_id) FILTER (WHERE ra.amenity_id IS NOT NULL),
            '{}'
          ) AS "amenityIds"
        FROM rooms r
        LEFT JOIN room_amenities ra
          ON ra.room_id = r.id
         AND ra.deleted_at IS NULL
        WHERE r.deleted_at IS NULL
          AND r.hotel_id = ANY($1::uuid[])
        GROUP BY r.hotel_id
      `,
      [uniqueIds],
    )) as Array<{
      hotelId: string;
      minPricePerNight: number | string | null;
      amenityIds: string[] | null;
    }>;

    return rows.map((row) => ({
      hotelId: row.hotelId,
      minPricePerNight:
        row.minPricePerNight === null ? null : Number(row.minPricePerNight),
      amenityIds: Array.isArray(row.amenityIds) ? row.amenityIds : [],
    }));
  }

  async create(
    data: CreateRoomData,
    amenityIds: string[],
  ): Promise<RoomWithAmenityIds> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(RoomEntity);
        const room = await repository.save(repository.create(data));
        await this.replaceAmenities(manager, room.id, amenityIds);
        return { room, amenityIds };
      });
    } catch (error) {
      this.rethrowRoomNumberConflict(error, data.hotelId, data.roomNumber);
    }
  }

  createBatch(data: CreateRoomBatchData, amenityIds: string[]): Promise<RoomWithAmenityIds[]> {
    const { roomNumbers, guestPolicy, ...shared } = data;
    return this.withBatchTransaction(shared.hotelId, roomNumbers, async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext(lower($2)))', [
        shared.hotelId, shared.roomType,
      ]);
      const [existing] = await manager.query<{ exists: boolean }[]>(
        `SELECT EXISTS (
           SELECT 1 FROM rooms WHERE hotel_id = $1 AND deleted_at IS NULL
             AND lower(regexp_replace(btrim(room_type), '[[:space:]]+', ' ', 'g')) = lower($2)
         ) AS "exists"`,
        [shared.hotelId, shared.roomType],
      );
      if (existing?.exists) throw new RoomTypeConflictException(shared.roomType);
      const rooms = await this.insertBatch(manager, shared, roomNumbers, amenityIds);
      await manager.query(
        `INSERT INTO room_guest_policies
           (hotel_id, room_type, max_adults, max_children, adult_age_from, free_child_max_age, child_surcharge_per_night)
         VALUES ($1, $2, $3, $4, $5, LEAST(11, $5::integer - 1), 0)
         ON CONFLICT (hotel_id, lower(btrim(room_type))) DO UPDATE SET
           room_type = EXCLUDED.room_type, max_adults = EXCLUDED.max_adults,
           max_children = EXCLUDED.max_children, adult_age_from = EXCLUDED.adult_age_from,
           free_child_max_age = EXCLUDED.free_child_max_age, child_surcharge_per_night = 0, updated_at = now()`,
        [shared.hotelId, shared.roomType, shared.maxOccupancy, guestPolicy.maxChildren, guestPolicy.adultAgeFrom],
      );
      return rooms.map((room) => ({ room, amenityIds }));
    });
  }

  copyBatch(
    sourceRoomId: string,
    hotelId: string,
    expectedRoomType: string,
    roomNumbers: string[],
    operationalStatus: RoomOperationalStatus,
  ): Promise<RoomWithAmenityIds[]> {
    return this.withBatchTransaction(hotelId, roomNumbers, async (manager) => {
      const source = await manager.getRepository(RoomEntity).findOne({
        where: { id: sourceRoomId, hotelId },
        lock: { mode: 'pessimistic_read' },
      });
      if (!source) throw new RoomNotFoundException(sourceRoomId);
      const { maxOccupancy, areaM2, pricePerNight, currency, description, roomType } = source;
      const sourceType = roomType.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
      if (sourceType !== expectedRoomType.toLocaleLowerCase('vi-VN')) throw new RoomTemplateChangedException();
      const links = await manager.getRepository(RoomAmenityEntity).findBy({ roomId: sourceRoomId });
      const amenityIds = links.map(({ amenityId }) => amenityId);
      const rooms = await this.insertBatch(manager, {
        hotelId, maxOccupancy, areaM2, pricePerNight, currency, description, roomType, operationalStatus,
      }, roomNumbers, amenityIds);

      // Image ordering and unlinking use the same per-room advisory lock.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`room-images:${sourceRoomId}`]);
      const covers = await manager.query<{ roomId: string; id: string }[]>(
        `WITH copied AS (
           INSERT INTO room_images (id, room_id, image_id, image_order)
           SELECT gen_random_uuid(), target.room_id, original.image_id, original.image_order
           FROM room_images original CROSS JOIN unnest($2::uuid[]) AS target(room_id)
           WHERE original.room_id = $1 AND original.deleted_at IS NULL
           RETURNING room_id, id, image_order
         )
         SELECT DISTINCT ON (room_id) room_id AS "roomId", id FROM copied
         ORDER BY room_id, image_order`,
        [sourceRoomId, rooms.map(({ id }) => id)],
      );
      const coverByRoom = new Map(covers.map(({ roomId, id }) => [roomId, id]));
      return rooms.map((room) => ({ room, amenityIds, roomImageId: coverByRoom.get(room.id) ?? null }));
    });
  }

  private async insertBatch(
    manager: EntityManager,
    shared: Omit<CreateRoomData, 'roomNumber'>,
    roomNumbers: string[],
    amenityIds: string[],
  ): Promise<RoomEntity[]> {
    const repository = manager.getRepository(RoomEntity);
    await this.assertBatchNumbersAvailable(repository, shared.hotelId, roomNumbers);
    const rooms = await repository.save(repository.create(
      [...roomNumbers].sort().map((roomNumber) => ({ ...shared, roomNumber })),
    ));
    if (amenityIds.length) {
      await manager.getRepository(RoomAmenityEntity).insert(
        rooms.flatMap(({ id: roomId }) => amenityIds.map((amenityId) => ({ roomId, amenityId }))),
      );
    }
    return rooms;
  }

  private async withBatchTransaction(
    hotelId: string,
    roomNumbers: string[],
    operation: (manager: EntityManager) => Promise<RoomWithAmenityIds[]>,
  ): Promise<RoomWithAmenityIds[]> {
    try {
      return await this.dataSource.transaction(operation);
    } catch (error) {
      if (error instanceof QueryFailedError &&
          (error.driverError as { constraint?: string }).constraint === 'UQ_rooms_hotel_room_number') {
        await this.assertBatchNumbersAvailable(this.roomRepository, hotelId, roomNumbers);
        throw new RoomNumberConflictException(hotelId, roomNumbers.join(', '));
      }
      throw error;
    }
  }

  private async assertBatchNumbersAvailable(
    repository: Repository<RoomEntity>,
    hotelId: string,
    roomNumbers: string[],
  ): Promise<void> {
    const used = await repository.find({
      where: { hotelId, roomNumber: In(roomNumbers) },
      select: { roomNumber: true },
    });
    if (used.length) throw new RoomNumberConflictException(hotelId, used.map((room) => room.roomNumber).join(', '));
  }

  async save(
    room: RoomEntity,
    amenityIds?: string[],
  ): Promise<RoomWithAmenityIds> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const savedRoom = await manager.getRepository(RoomEntity).save(room);
        let resolvedAmenityIds = amenityIds;
        if (resolvedAmenityIds !== undefined) {
          await this.replaceAmenities(manager, room.id, resolvedAmenityIds);
        } else {
          const links = await manager.getRepository(RoomAmenityEntity).findBy({
            roomId: room.id,
          });
          resolvedAmenityIds = links.map((link) => link.amenityId);
        }
        return { room: savedRoom, amenityIds: resolvedAmenityIds };
      });
    } catch (error) {
      this.rethrowRoomNumberConflict(error, room.hotelId, room.roomNumber);
    }
  }

  async delete(room: RoomEntity): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(RoomAmenityEntity).softDelete({
        roomId: room.id,
        deletedAt: IsNull(),
      });
      await manager.getRepository(RoomEntity).softRemove(room);
    });
  }

  private async findAmenityIds(
    roomIds: string[],
  ): Promise<Map<string, string[]>> {
    if (roomIds.length === 0) return new Map();
    const links = await this.roomAmenityRepository.find({
      where: { roomId: In(roomIds) },
      order: { amenityId: 'ASC' },
    });
    const result = new Map<string, string[]>();
    for (const link of links) {
      const ids = result.get(link.roomId) ?? [];
      ids.push(link.amenityId);
      result.set(link.roomId, ids);
    }
    return result;
  }

  private async findPrimaryImageIds(
    roomIds: string[],
  ): Promise<Map<string, string>> {
    if (roomIds.length === 0) return new Map();
    const rows = (await this.dataSource.query(
      `SELECT DISTINCT ON (room_id)
         room_id AS "roomId", id AS "roomImageId"
       FROM room_images
       WHERE room_id = ANY($1::uuid[]) AND deleted_at IS NULL
       ORDER BY room_id, image_order ASC, id ASC`,
      [roomIds],
    )) as Array<{ roomId: string; roomImageId: string }>;
    return new Map(rows.map((row) => [row.roomId, row.roomImageId]));
  }

  private async replaceAmenities(
    manager: EntityManager,
    roomId: string,
    amenityIds: string[],
  ): Promise<void> {
    const repository = manager.getRepository(RoomAmenityEntity);
    await repository.softDelete({ roomId, deletedAt: IsNull() });
    if (amenityIds.length > 0) {
      await repository.insert(
        amenityIds.map((amenityId) => ({ roomId, amenityId })),
      );
    }
  }

  private rethrowRoomNumberConflict(
    error: unknown,
    hotelId: string,
    roomNumber: string,
  ): never {
    if (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string }).code === '23505'
    ) {
      throw new RoomNumberConflictException(hotelId, roomNumber);
    }
    throw error;
  }
}
