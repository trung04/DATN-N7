import type { AutomaticSettlementScheduleEntity } from '../entities/automatic-settlement-schedule.entity';

export const AUTOMATIC_SETTLEMENT_SCHEDULE_REPOSITORY = Symbol('AUTOMATIC_SETTLEMENT_SCHEDULE_REPOSITORY');

export type SettlementScheduleSettings = Pick<
  AutomaticSettlementScheduleEntity, 'enabled' | 'frequency' | 'day' | 'runTime' | 'hotelIds'
>;

export interface AutomaticSettlementScheduleRepository {
  get(): Promise<AutomaticSettlementScheduleEntity>;
  save(settings: SettlementScheduleSettings, nextRunAt: Date | null | undefined, revision: number): Promise<boolean>;
  claim(schedule: AutomaticSettlementScheduleEntity, token: string, now: Date, until: Date): Promise<boolean>;
  renewClaim(token: string, until: Date): Promise<boolean>;
  finish(
    token: string,
    nextRunAt: Date,
    lastRunAt: Date,
    issues: AutomaticSettlementScheduleEntity['lastRunIssues'],
  ): Promise<void>;
  release(token: string): Promise<void>;
}
