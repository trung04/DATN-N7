import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRoomArea1794500022000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "rooms"
        ADD COLUMN "area_m2" numeric(8, 2),
        ADD CONSTRAINT "CHK_rooms_area_m2" CHECK ("area_m2" BETWEEN 0.01 AND 999999.99)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "rooms"
        DROP CONSTRAINT "CHK_rooms_area_m2",
        DROP COLUMN "area_m2"
    `);
  }
}
