import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type EntityManager } from 'typeorm';
import {
  ImageEntity,
  ImageStorageProvider,
} from '../../media/entities/image.entity';
import { makeLodgingImagePrimary } from '../../media/reorder-lodging-images';
import { RoomImageEntity } from '../entities/room-image.entity';
import { RoomEntity } from '../entities/room.entity';
import { RoomImageUploadConflictException } from '../exceptions/room-image.exceptions';
import type {
  CreateRoomImageData,
  RoomImageRepository,
  RoomImageUploadBatch,
} from '../interfaces/room-image.repository.interface';

@Injectable()
export class TypeOrmRoomImageRepository implements RoomImageRepository {
  constructor(
    @InjectRepository(RoomImageEntity)
    private readonly images: Repository<RoomImageEntity>,
    @InjectRepository(RoomEntity)
    private readonly rooms: Repository<RoomEntity>,
  ) {}
  room(roomId: string) {
    return this.rooms.findOneBy({ id: roomId });
  }
  list(roomId: string) {
    return this.images.find({
      where: { roomId },
      order: { imageOrder: 'ASC', id: 'ASC' },
    });
  }
  find(roomId: string, imageId: string) {
    return this.images.findOneBy({ id: imageId, roomId });
  }
  create(data: CreateRoomImageData): Promise<RoomImageEntity> {
    return this.images.manager.transaction(async (manager) => {
      await this.lockOrder(manager, data.roomId);
      const [link] = await this.insertImages(manager, data.roomId, [data]);
      return link;
    });
  }
  findUploadedBatch(roomId: string, batch: RoomImageUploadBatch) {
    return this.readUploadedBatch(this.images.manager, roomId, batch);
  }
  createBatch(
    roomId: string,
    data: CreateRoomImageData[],
    batch: RoomImageUploadBatch,
    primaryIndex?: number,
  ): Promise<{ images: RoomImageEntity[]; replayed: boolean }> {
    return this.images.manager.transaction(async (manager) => {
      await this.lockOrder(manager, roomId);
      const replay = await this.readUploadedBatch(manager, roomId, batch);
      if (replay) return { images: replay, replayed: true };
      const images = await this.insertImages(manager, roomId, data);
      if (primaryIndex === undefined) return { images, replayed: false };
      await makeLodgingImagePrimary(
        manager,
        'room',
        roomId,
        data[primaryIndex].id,
      );
      return {
        images: await this.batchImages(manager, roomId, batch.imageIds),
        replayed: false,
      };
    });
  }
  private async lockOrder(
    manager: EntityManager,
    roomId: string,
  ): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `room-images:${roomId}`,
    ]);
  }
  private async readUploadedBatch(
    manager: EntityManager,
    roomId: string,
    batch: RoomImageUploadBatch,
  ): Promise<RoomImageEntity[] | null> {
    // Include soft-deleted rows so a retry never restores deliberately removed photos.
    const [stored] = (await manager.query(
      `SELECT i.object_key AS "objectKey"
       FROM room_images ri JOIN images i ON i.id = ri.image_id
       WHERE ri.room_id = $1 AND ri.id = $2`,
      [roomId, batch.imageIds[0]],
    )) as Array<{ objectKey: string | null }>;
    if (!stored) return null;
    if (!stored.objectKey?.startsWith(batch.objectPrefix)) {
      throw new RoomImageUploadConflictException();
    }
    return this.batchImages(manager, roomId, batch.imageIds);
  }
  private batchImages(manager: EntityManager, roomId: string, ids: string[]) {
    return manager.getRepository(RoomImageEntity).find({
      where: { roomId, id: In(ids) },
      order: { imageOrder: 'ASC', id: 'ASC' },
    });
  }
  private async insertImages(
    manager: EntityManager,
    roomId: string,
    entries: CreateRoomImageData[],
  ) {
    const [order] = (await manager.query(
      'SELECT COALESCE(MAX(image_order),0)+1 AS value FROM room_images WHERE room_id=$1 AND deleted_at IS NULL',
      [roomId],
    )) as Array<{ value: number }>;
    const images = manager.getRepository(ImageEntity);
    const stored = await images.save(
      images.create(
        entries.map((data) => ({
          id: data.id,
          storageProvider: ImageStorageProvider.MINIO,
          objectKey: data.objectKey,
          imageUrl: null,
          fallbackUrl: null,
          contentType: data.contentType,
          byteSize: data.byteSize,
          width: data.width,
          height: data.height,
          altText: null,
          sourceProvider: null,
          sourceUrl: null,
          attributionText: null,
        })),
      ),
    );
    const links = manager.getRepository(RoomImageEntity);
    return links.save(
      links.create(
        stored.map((image, index) => ({
          id: image.id,
          roomId,
          imageId: image.id,
          imageOrder: order.value + index,
          image,
        })),
      ),
    );
  }
  async delete(
    roomId: string,
    imageId: string,
  ): Promise<{ objectKey?: string } | null> {
    return this.images.manager.transaction(async (manager) => {
      await this.lockOrder(manager, roomId);
      const links = manager.getRepository(RoomImageEntity);
      const link = await links.findOneBy({ id: imageId, roomId });
      if (!link) return null;

      // Copied galleries share the asset. Clean it up only after the last link is removed.
      const assets = manager.getRepository(ImageEntity);
      const image = await assets.findOne({
        where: { id: link.imageId },
        lock: { mode: 'pessimistic_write' },
      });
      await links.softDelete(link.id);
      if (
        !image?.objectKey ||
        image.storageProvider !== ImageStorageProvider.MINIO ||
        image.sourceProvider ||
        (await links.existsBy({ imageId: link.imageId }))
      )
        return {};
      const origin =
        link.id === link.imageId
          ? link
          : await links.findOne({
              where: { id: link.imageId, imageId: link.imageId },
              withDeleted: true,
              loadEagerRelations: false,
            });
      if (
        !origin ||
        (image.objectKey !== `rooms/${origin.roomId}/${image.id}.webp` &&
          !image.objectKey.startsWith(`rooms/${origin.roomId}/batches/`))
      )
        return {};
      await assets.softDelete(image.id);
      return { objectKey: image.objectKey };
    });
  }
  async makePrimary(
    roomId: string,
    imageId: string,
  ): Promise<RoomImageEntity | null> {
    const found = await this.images.manager.transaction((manager) =>
      makeLodgingImagePrimary(manager, 'room', roomId, imageId),
    );
    return found ? this.find(roomId, imageId) : null;
  }
}
