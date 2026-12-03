import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUnaccentPlaceSearchDocument1796200000000 implements MigrationInterface {
  name = 'AddUnaccentPlaceSearchDocument1796200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE EXTENSION IF NOT EXISTS unaccent;
      CREATE OR REPLACE FUNCTION public.immutable_unaccent_vi(input text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE PARALLEL SAFE STRICT
      AS $func$
        SELECT translate(public.unaccent('public.unaccent'::regdictionary, input), 'đĐ', 'dD');
      $func$;
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_places_active_search";
      ALTER TABLE "places" DROP COLUMN IF EXISTS "search_document";
      ALTER TABLE "places"
        ADD "search_document" tsvector GENERATED ALWAYS AS (
          to_tsvector(
            'simple',
            "name" || ' ' ||
            coalesce("description", '') || ' ' ||
            coalesce("address", '') || ' ' ||
            coalesce("city", '') || ' ' ||
            coalesce("province_code", '') || ' ' ||
            public.immutable_unaccent_vi(
              "name" || ' ' ||
              coalesce("description", '') || ' ' ||
              coalesce("address", '') || ' ' ||
              coalesce("city", '') || ' ' ||
              coalesce("province_code", '')
            )
          )
        ) STORED;
      CREATE INDEX "idx_places_active_search"
        ON "places" USING GIN ("search_document")
        WHERE "deleted_at" IS NULL AND "status" = 'ACTIVE';
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_places_active_search";
      ALTER TABLE "places" DROP COLUMN IF EXISTS "search_document";
      ALTER TABLE "places"
        ADD "search_document" tsvector GENERATED ALWAYS AS (
          to_tsvector(
            'simple',
            "name" || ' ' ||
            coalesce("description", '') || ' ' ||
            coalesce("address", '') || ' ' ||
            coalesce("city", '') || ' ' ||
            coalesce("province_code", '')
          )
        ) STORED;
      CREATE INDEX "idx_places_active_search"
        ON "places" USING GIN ("search_document")
        WHERE "deleted_at" IS NULL AND "status" = 'ACTIVE';
      DROP FUNCTION IF EXISTS public.immutable_unaccent_vi(text);
    `);
  }
}
