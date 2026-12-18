import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPlaceTrigramSearchIndexes1796700000000 implements MigrationInterface {
  name = 'AddPlaceTrigramSearchIndexes1796700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_places_active_name_unaccent_trgm"
        ON "places" USING GIN (lower(public.immutable_unaccent_vi("name")) gin_trgm_ops)
        WHERE "deleted_at" IS NULL AND "status" = 'ACTIVE';
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_places_active_city_unaccent_trgm"
        ON "places" USING GIN (lower(public.immutable_unaccent_vi(coalesce("city", ''))) gin_trgm_ops)
        WHERE "deleted_at" IS NULL AND "status" = 'ACTIVE';
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_places_active_address_unaccent_trgm"
        ON "places" USING GIN (lower(public.immutable_unaccent_vi(coalesce("address", ''))) gin_trgm_ops)
        WHERE "deleted_at" IS NULL AND "status" = 'ACTIVE';
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_places_active_address_unaccent_trgm";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_places_active_city_unaccent_trgm";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_places_active_name_unaccent_trgm";`,
    );
  }
}
