import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingAndHotelPaginationIndexes1796500000000 implements MigrationInterface {
  name = 'AddBookingAndHotelPaginationIndexes1796500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_bookings_tourist_created_id"
        ON "bookings" ("tourist_id", "created_at" DESC, "id" ASC);
      CREATE INDEX IF NOT EXISTS "IDX_bookings_hotel_created_id"
        ON "bookings" ("hotel_id", "created_at" DESC, "id" ASC);
      CREATE INDEX IF NOT EXISTS "IDX_bookings_created_id"
        ON "bookings" ("created_at" DESC, "id" ASC);
      CREATE INDEX IF NOT EXISTS "IDX_bookings_active_overlap"
        ON "bookings" ("hotel_id", "check_in_date", "check_out_date")
        WHERE "booking_status" IN ('CONFIRMED', 'PENDING');
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_bookings_booking_code_trgm"
        ON "bookings" USING GIN ("booking_code" gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS "IDX_bookings_guest_name_trgm"
        ON "bookings" USING GIN ("guest_name" gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS "IDX_bookings_guest_email_trgm"
        ON "bookings" USING GIN ("guest_email" gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS "IDX_hotels_name_trgm"
        ON "hotels" USING GIN ("name" gin_trgm_ops);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_hotels_status_created_id"
        ON "hotels" ("status", "created_at" DESC, "id" ASC);
      CREATE INDEX IF NOT EXISTS "IDX_hotels_owner_name_id"
        ON "hotels" ("owner_user_id", "name" ASC, "id" ASC);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_hotels_owner_name_id";
      DROP INDEX IF EXISTS "IDX_hotels_status_created_id";
      DROP INDEX IF EXISTS "IDX_hotels_name_trgm";
      DROP INDEX IF EXISTS "IDX_bookings_guest_email_trgm";
      DROP INDEX IF EXISTS "IDX_bookings_guest_name_trgm";
      DROP INDEX IF EXISTS "IDX_bookings_booking_code_trgm";
      DROP INDEX IF EXISTS "IDX_bookings_active_overlap";
      DROP INDEX IF EXISTS "IDX_bookings_created_id";
      DROP INDEX IF EXISTS "IDX_bookings_hotel_created_id";
      DROP INDEX IF EXISTS "IDX_bookings_tourist_created_id";
    `);
  }
}
