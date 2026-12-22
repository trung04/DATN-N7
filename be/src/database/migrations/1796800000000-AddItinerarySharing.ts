import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddItinerarySharing1796800000000 implements MigrationInterface {
  name = 'AddItinerarySharing1796800000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "itineraries"
        ADD COLUMN "share_token" varchar(64) NULL,
        ADD COLUMN "is_shared" boolean NOT NULL DEFAULT false,
        ADD COLUMN "shared_at" timestamptz NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_itineraries_share_token"
        ON "itineraries" ("share_token")
        WHERE "share_token" IS NOT NULL AND "deleted_at" IS NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "UQ_itineraries_share_token"');
    await queryRunner.query(`
      ALTER TABLE "itineraries"
        DROP COLUMN IF EXISTS "shared_at",
        DROP COLUMN IF EXISTS "is_shared",
        DROP COLUMN IF EXISTS "share_token"
    `);
  }
}
