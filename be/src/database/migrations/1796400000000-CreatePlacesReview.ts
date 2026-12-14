import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePlacesReview1796400000000 implements MigrationInterface {
  name = 'CreatePlacesReview1796400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "places_review" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "place_id" uuid NOT NULL,
        "user_id" uuid NULL,
        "source_review_id" varchar(120) NULL,
        "source_type" varchar(20) NOT NULL DEFAULT 'USER',
        "rating" numeric(2,1) NOT NULL,
        "content" text NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'VISIBLE',
        "occurred_at" timestamptz NOT NULL DEFAULT now(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz NULL,
        CONSTRAINT "PK_places_review_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_places_review_place"
          FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_places_review_user"
          FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_places_review_rating"
          CHECK ("rating" >= 1 AND "rating" <= 5),
        CONSTRAINT "CHK_places_review_content_nonempty"
          CHECK (btrim("content") <> ''),
        CONSTRAINT "CHK_places_review_source_type"
          CHECK ("source_type" IN ('SOURCE_IMPORT', 'USER', 'GUEST')),
        CONSTRAINT "CHK_places_review_status"
          CHECK ("status" IN ('VISIBLE', 'HIDDEN', 'PENDING'))
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_places_review_place_visible_occurred"
        ON "places_review" ("place_id", "occurred_at" DESC, "id" DESC)
        WHERE "deleted_at" IS NULL AND "status" = 'VISIBLE'
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_places_review_place_rating"
        ON "places_review" ("place_id", "rating")
        WHERE "deleted_at" IS NULL AND "status" = 'VISIBLE'
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_places_review_user_id"
        ON "places_review" ("user_id")
        WHERE "user_id" IS NOT NULL AND "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_places_review_source_id_active"
        ON "places_review" ("source_review_id")
        WHERE "source_review_id" IS NOT NULL AND "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name = 'place_source_reviews'
        ) THEN
          INSERT INTO "places_review" (
            "place_id",
            "user_id",
            "source_review_id",
            "source_type",
            "rating",
            "content",
            "status",
            "occurred_at",
            "created_at",
            "updated_at"
          )
          SELECT
            src."place_id",
            NULL,
            src."source_review_id",
            'SOURCE_IMPORT',
            src."rating"::numeric(2,1),
            btrim(src."content"),
            'VISIBLE',
            COALESCE(src."reviewed_at", src."created_at", now()),
            COALESCE(src."created_at", now()),
            COALESCE(src."updated_at", now())
          FROM "place_source_reviews" src
          INNER JOIN "places" p ON p."id" = src."place_id"
          WHERE src."deleted_at" IS NULL
            AND btrim(src."content") <> ''
            AND src."rating" BETWEEN 1 AND 5
          ON CONFLICT DO NOTHING;
        END IF;
      END
      $$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "UQ_places_review_source_id_active"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_places_review_user_id"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_places_review_place_rating"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_places_review_place_visible_occurred"');
    await queryRunner.query('DROP TABLE IF EXISTS "places_review"');
  }
}
