import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { randomUUID } from 'node:crypto';
import { DomainException } from '../../../common/exceptions/domain.exception';
import { ListHotelsRequest } from '../../hotels/dtos/requests/list-hotels.request';
import { HotelsService } from '../../hotels/services/hotels.service';
import type { AutomaticSettlementCadenceRequest, UpdateAutomaticSettlementScheduleRequest } from '../dtos/requests/update-automatic-settlement-schedule.request';
import type { AutomaticSettlementRunResponse } from '../dtos/responses/automatic-settlement-run.response';
import { SettlementFrequency } from '../entities/automatic-settlement-schedule.entity';
import type { AutomaticSettlementScheduleEntity } from '../entities/automatic-settlement-schedule.entity';
import { AUTOMATIC_SETTLEMENT_SCHEDULE_REPOSITORY } from '../interfaces/automatic-settlement-schedule.repository.interface';
import type { AutomaticSettlementScheduleRepository } from '../interfaces/automatic-settlement-schedule.repository.interface';
import { nextSettlementRun, previousSettlementPeriod, SETTLEMENT_TIME_ZONE } from './settlement-schedule-calendar';
import { SettlementsService } from './settlements.service';

const CRON_NAME = 'automatic-hotel-settlement';
const CLAIM_MS = 5 * 60_000;
const RETRY_MS = 30_000;

@Injectable()
export class AutomaticSettlementScheduleService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AutomaticSettlementScheduleService.name);
  private armSequence = 0;
  private closing = false;

  constructor(
    @Inject(AUTOMATIC_SETTLEMENT_SCHEDULE_REPOSITORY)
    private readonly repository: AutomaticSettlementScheduleRepository,
    private readonly scheduler: SchedulerRegistry,
    private readonly hotels: HotelsService,
    private readonly settlements: SettlementsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.rearm();
  }

  onModuleDestroy(): void {
    this.closing = true;
    this.clearCron();
  }

  async get() {
    const schedule = await this.repository.get();
    return {
      enabled: schedule.enabled,
      frequency: schedule.frequency,
      day: schedule.day,
      runTime: schedule.runTime,
      hotelIds: schedule.hotelIds,
      timeZone: SETTLEMENT_TIME_ZONE,
      revision: schedule.revision,
      nextRunAt: schedule.nextRunAt?.toISOString() ?? null,
      nextPeriod: schedule.nextRunAt ? previousSettlementPeriod(schedule.frequency, schedule.nextRunAt) : null,
      lastRunAt: schedule.lastRunAt?.toISOString() ?? null,
      lastRunIssues: schedule.lastRunIssues,
    };
  }

  preview(input: AutomaticSettlementCadenceRequest) {
    const nextRunAt = this.calculateNextRun(input);
    return { nextRunAt: nextRunAt.toISOString(), nextPeriod: previousSettlementPeriod(input.frequency, nextRunAt) };
  }

  async runNow(hotelId: string, adminId: string): Promise<AutomaticSettlementRunResponse> {
    const schedule = await this.repository.get();
    if (schedule.hotelIds && !schedule.hotelIds.includes(hotelId)) {
      throw new BadRequestException('Khách sạn không thuộc phạm vi chi trả tự động đã cấu hình.');
    }
    await this.hotels.assertActive(hotelId);
    const period = previousSettlementPeriod(schedule.frequency, new Date());
    const batch = await this.settlements.settleAutomatically({ hotelId, ...period }, adminId);
    return {
      hotelId,
      ...period,
      batchId: batch?.id ?? null,
      automatic: batch?.automatic ?? null,
      status: batch?.status ?? null,
      bookingCount: batch?.bookingCount ?? 0,
      failureReason: batch?.failureReason ?? null,
    };
  }

  async update(input: UpdateAutomaticSettlementScheduleRequest) {
    const upcoming = this.calculateNextRun(input);
    if (input.hotelIds?.length === 0) throw new BadRequestException('Chọn ít nhất một khách sạn.');
    if (input.enabled && input.hotelIds) {
      for (const id of input.hotelIds) await this.hotels.assertActive(id);
    }

    const current = await this.repository.get();
    const sameCadence = current.enabled && current.nextRunAt && current.frequency === input.frequency &&
      current.day === input.day && current.runTime === input.runTime;
    const nextRunAt = input.enabled
      ? sameCadence ? undefined : upcoming
      : null;
    const { revision, ...settings } = input;
    if (!await this.repository.save(settings, nextRunAt, revision)) {
      throw new ConflictException('Lịch chi trả đã thay đổi. Tải lại cấu hình trước khi lưu.');
    }
    await this.rearm();
    return this.get();
  }

  private calculateNextRun(input: AutomaticSettlementCadenceRequest): Date {
    if (input.frequency === SettlementFrequency.WEEKLY && input.day > 7) {
      throw new BadRequestException('Chọn thứ từ 1 (thứ Hai) đến 7 (Chủ nhật).');
    }
    return nextSettlementRun(input, new Date());
  }

  private clearCron(): void {
    if (this.scheduler.doesExist('cron', CRON_NAME)) this.scheduler.deleteCronJob(CRON_NAME);
  }

  private arm(at: Date): void {
    this.clearCron();
    const job = CronJob.from({
      cronTime: at,
      onTick: () => { void this.runDue(); },
      unrefTimeout: true,
    });
    this.scheduler.addCronJob(CRON_NAME, job);
    job.start();
  }

  private async rearm(minimumDelayMs = 0): Promise<void> {
    const sequence = ++this.armSequence;
    try {
      const schedule = await this.repository.get();
      if (this.closing || sequence !== this.armSequence) return;
      if (!schedule.enabled || !schedule.nextRunAt) {
        this.clearCron();
        return;
      }
      this.arm(new Date(Math.max(
        Date.now() + Math.max(minimumDelayMs, 100),
        schedule.nextRunAt.getTime(),
        schedule.claimUntil?.getTime() ?? 0,
      )));
    } catch {
      this.logger.warn('Could not register the automatic settlement schedule.');
      if (!this.closing && sequence === this.armSequence) this.arm(new Date(Date.now() + RETRY_MS));
    }
  }

  private async runDue(): Promise<void> {
    let delay = 0;
    try {
      const schedule = await this.repository.get();
      const now = new Date();
      if (!schedule.enabled || !schedule.nextRunAt || schedule.nextRunAt > now) return;
      const token = randomUUID();
      if (!await this.repository.claim(schedule, token, now, new Date(now.getTime() + CLAIM_MS))) return;
      try {
        const issues = await this.processPeriod(schedule, schedule.nextRunAt, token);
        if (issues) {
          await this.repository.finish(token, nextSettlementRun(schedule, schedule.nextRunAt), now, issues);
        } else await this.repository.release(token);
      } catch (error) {
        await this.repository.release(token);
        throw error;
      }
    } catch {
      delay = RETRY_MS;
      this.logger.warn('Could not finish an automatic settlement period. It will be retried.');
    } finally {
      if (!this.closing) await this.rearm(delay);
    }
  }

  private async processPeriod(schedule: AutomaticSettlementScheduleEntity, scheduledAt: Date, token: string) {
    const period = previousSettlementPeriod(schedule.frequency, scheduledAt);
    const issues: AutomaticSettlementScheduleEntity['lastRunIssues'] = [];
    const selected = schedule.hotelIds ? new Set(schedule.hotelIds) : null;
    const limit = 100;
    let total = 0;
    let page = 1;
    do {
      const hotels = await this.hotels.findPublicPage(Object.assign(new ListHotelsRequest(), { page, limit }));
      total = hotels.total;
      for (const hotel of hotels.items) {
        if (selected && !selected.has(hotel.id)) continue;
        if (this.closing || !await this.repository.renewClaim(token, new Date(Date.now() + CLAIM_MS))) return null;
        try {
          await this.settlements.settleAutomatically({ hotelId: hotel.id, ...period });
        } catch (error) {
          if (!(error instanceof BadRequestException || error instanceof ConflictException ||
                error instanceof NotFoundException || error instanceof DomainException)) {
            throw error;
          }
          issues.push({ hotelId: hotel.id, hotelName: hotel.name });
        }
      }
    } while (page++ * limit < total);
    return issues;
  }
}
