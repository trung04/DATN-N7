import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRoomActiveHotelIndex1796600000000 implements MigrationInterface {
  name = 'AddRoomActiveHotelIndex1796600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_rooms_active_hotel_status_id"
        ON "rooms" ("hotel_id", "operational_status", "id" ASC)
        WHERE "deleted_at" IS NULL;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_rooms_active_hotel_status_id";
    `);
  }
}
