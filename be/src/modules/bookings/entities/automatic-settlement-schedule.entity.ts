import { Column, Entity, PrimaryColumn } from 'typeorm';

export enum SettlementFrequency {
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
}

@Entity({ name: 'automatic_settlement_schedule' })
export class AutomaticSettlementScheduleEntity {
  @PrimaryColumn({ type: 'integer' })
  id: number;

  @Column({ type: 'boolean', default: false })
  enabled: boolean;

  @Column({ type: 'varchar', length: 7, default: SettlementFrequency.WEEKLY })
  frequency: SettlementFrequency;

  @Column({ type: 'integer', default: 1 })
  day: number;

  @Column({ name: 'run_time', type: 'varchar', length: 5, default: '09:00' })
  runTime: string;

  @Column({ name: 'hotel_ids', type: 'uuid', array: true, nullable: true })
  hotelIds: string[] | null;

  @Column({ name: 'next_run_at', type: 'timestamptz', nullable: true })
  nextRunAt: Date | null;

  @Column({ name: 'last_run_at', type: 'timestamptz', nullable: true })
  lastRunAt: Date | null;

  @Column({ name: 'last_run_issues', type: 'jsonb', default: () => "'[]'::jsonb" })
  lastRunIssues: { hotelId: string; hotelName: string }[];

  @Column({ type: 'integer', default: 0 })
  revision: number;

  @Column({ name: 'claim_token', type: 'uuid', nullable: true })
  claimToken: string | null;

  @Column({ name: 'claim_until', type: 'timestamptz', nullable: true })
  claimUntil: Date | null;
}
