import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import type { AutomaticPayoutJob } from '../../interfaces/settlement.repository.interface';
import { SettlementsService } from '../../services/settlements.service';

const QUEUE_NAME = 'automatic-hotel-payouts';
const QUEUE_PREFIX = 'datn-n7-bookings';

@Injectable()
export class AutomaticSettlementPayoutQueue implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutomaticSettlementPayoutQueue.name);
  private queue?: Queue<AutomaticPayoutJob>;
  private worker?: Worker<AutomaticPayoutJob>;
  private timer?: ReturnType<typeof setInterval>;
  private dispatching?: Promise<void>;
  private closing = false;

  constructor(private readonly config: ConfigService, private readonly settlements: SettlementsService) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      if (this.dispatching || this.closing) return;
      this.dispatching = this.dispatch()
        .catch(() => { this.logger.warn('Could not enqueue automatic hotel payouts.'); })
        .finally(() => { this.dispatching = undefined; });
    }, 10_000);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    if (this.timer) clearInterval(this.timer);
    await this.queue?.close();
    await this.dispatching;
    await this.worker?.close();
  }

  private async dispatch(): Promise<void> {
    // PROCESSING rows are committed with their request ID before enqueueing, so
    // Redis downtime or a backend restart cannot lose an approved payout.
    const due = await this.settlements.findDueAutomaticPayouts();
    if (this.closing || !due.length) return;
    const queue = this.getQueue();
    await queue.addBulk(due.map((job) => ({
      name: 'process-payout',
      data: job,
      opts: { jobId: `${job.id}-${job.requestId}`, removeOnComplete: true, removeOnFail: true },
    })));
  }

  private getQueue(): Queue<AutomaticPayoutJob> {
    if (this.queue) return this.queue;
    const connection = {
      host: this.config.getOrThrow<string>('REDIS_HOST'),
      port: this.config.getOrThrow<number>('REDIS_PORT'),
      db: this.config.getOrThrow<number>('REDIS_DB'),
      username: this.config.get<string>('REDIS_USERNAME') || undefined,
      password: this.config.get<string>('REDIS_PASSWORD') || undefined,
      connectTimeout: this.config.getOrThrow<number>('REDIS_CONNECT_TIMEOUT_MS'),
      tls: this.config.get<boolean>('REDIS_TLS') ? {} : undefined,
    };
    this.queue = new Queue<AutomaticPayoutJob>(QUEUE_NAME, {
      prefix: QUEUE_PREFIX,
      connection: { ...connection, enableOfflineQueue: false, maxRetriesPerRequest: 1 },
    });
    this.worker = new Worker<AutomaticPayoutJob>(QUEUE_NAME, async ({ data }) => {
      await this.settlements.processAutomaticPayout(data.id, data.requestId);
    }, { prefix: QUEUE_PREFIX, connection: { ...connection, maxRetriesPerRequest: null } });
    this.queue.on('error', () => { this.logger.warn('Hotel payout queue is unavailable.'); });
    this.worker.on('error', () => { this.logger.warn('Hotel payout worker is unavailable.'); });
    this.worker.on('failed', () => { this.logger.warn('A hotel payout needs another processing attempt.'); });
    return this.queue;
  }
}
