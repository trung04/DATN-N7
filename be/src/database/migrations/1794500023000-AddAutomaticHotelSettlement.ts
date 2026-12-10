import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAutomaticHotelSettlement1794500023000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE settlement_batches ADD COLUMN automatic boolean NOT NULL DEFAULT false;
      CREATE INDEX "IDX_settlement_batches_automatic_payout"
        ON settlement_batches (updated_at, id)
        WHERE automatic AND status = 'PROCESSING' AND transfer_mode = 'PAYOS';

      CREATE TABLE automatic_settlement_schedule (
        id integer PRIMARY KEY CHECK (id = 1),
        enabled boolean NOT NULL DEFAULT false,
        frequency varchar(7) NOT NULL DEFAULT 'WEEKLY',
        day integer NOT NULL DEFAULT 1,
        run_time varchar(5) NOT NULL DEFAULT '09:00',
        hotel_ids uuid[],
        next_run_at timestamptz,
        last_run_at timestamptz,
        last_run_issues jsonb NOT NULL DEFAULT '[]'::jsonb,
        revision integer NOT NULL DEFAULT 0,
        claim_token uuid,
        claim_until timestamptz,
        CHECK ((frequency = 'WEEKLY' AND day BETWEEN 1 AND 7)
          OR (frequency = 'MONTHLY' AND day BETWEEN 1 AND 31))
      );

      INSERT INTO automatic_settlement_schedule (id) VALUES (1);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE automatic_settlement_schedule;
      DROP INDEX "IDX_settlement_batches_automatic_payout";
      ALTER TABLE settlement_batches DROP COLUMN automatic;
    `);
  }
}
