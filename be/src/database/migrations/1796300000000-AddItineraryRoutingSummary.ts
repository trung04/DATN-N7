import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddItineraryRoutingSummary1796300000000
  implements MigrationInterface
{
  name = 'AddItineraryRoutingSummary1796300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "itineraries"
        ADD COLUMN IF NOT EXISTS "routing_summary" jsonb NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "itineraries"
        DROP CONSTRAINT IF EXISTS "CHK_itineraries_routing_summary_object"
    `);
    await queryRunner.query(`
      ALTER TABLE "itineraries"
        ADD CONSTRAINT "CHK_itineraries_routing_summary_object"
        CHECK ("routing_summary" IS NULL OR jsonb_typeof("routing_summary") = 'object')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "itineraries"
        DROP CONSTRAINT IF EXISTS "CHK_itineraries_routing_summary_object"
    `);
    await queryRunner.query(`
      ALTER TABLE "itineraries"
        DROP COLUMN IF EXISTS "routing_summary"
    `);
  }
}
