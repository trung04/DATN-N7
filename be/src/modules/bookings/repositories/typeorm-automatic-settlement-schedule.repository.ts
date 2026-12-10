import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AutomaticSettlementScheduleEntity } from '../entities/automatic-settlement-schedule.entity';
import type {
  AutomaticSettlementScheduleRepository, SettlementScheduleSettings,
} from '../interfaces/automatic-settlement-schedule.repository.interface';

const SCHEDULE_ID = 1;

@Injectable()
export class TypeOrmAutomaticSettlementScheduleRepository implements AutomaticSettlementScheduleRepository {
  constructor(
    @InjectRepository(AutomaticSettlementScheduleEntity)
    private readonly schedules: Repository<AutomaticSettlementScheduleEntity>,
  ) {}

  get(): Promise<AutomaticSettlementScheduleEntity> {
    return this.schedules.findOneByOrFail({ id: SCHEDULE_ID });
  }

  async save(settings: SettlementScheduleSettings, nextRunAt: Date | null | undefined, revision: number): Promise<boolean> {
    const result = await this.schedules.update({ id: SCHEDULE_ID, revision }, {
      ...settings,
      revision: revision + 1,
      ...(nextRunAt === undefined ? {} : { nextRunAt }),
      claimToken: null,
      claimUntil: null,
    });
    return result.affected === 1;
  }

  async claim(schedule: AutomaticSettlementScheduleEntity, token: string, now: Date, until: Date): Promise<boolean> {
    const result = await this.schedules.createQueryBuilder().update()
      .set({ claimToken: token, claimUntil: until })
      .where('id = :id AND enabled AND revision = :revision AND next_run_at = :nextRunAt', {
        id: SCHEDULE_ID, revision: schedule.revision, nextRunAt: schedule.nextRunAt,
      })
      .andWhere('next_run_at <= :now AND (claim_until IS NULL OR claim_until <= :now)', { now })
      .execute();
    return result.affected === 1;
  }

  async renewClaim(token: string, until: Date): Promise<boolean> {
    const result = await this.schedules.update({ id: SCHEDULE_ID, claimToken: token }, { claimUntil: until });
    return result.affected === 1;
  }

  async finish(
    token: string,
    nextRunAt: Date,
    lastRunAt: Date,
    issues: AutomaticSettlementScheduleEntity['lastRunIssues'],
  ): Promise<void> {
    await this.schedules.update({ id: SCHEDULE_ID, claimToken: token }, {
      nextRunAt, lastRunAt, lastRunIssues: issues, claimToken: null, claimUntil: null,
    });
  }

  async release(token: string): Promise<void> {
    await this.schedules.update({ id: SCHEDULE_ID, claimToken: token }, { claimToken: null, claimUntil: null });
  }
}
