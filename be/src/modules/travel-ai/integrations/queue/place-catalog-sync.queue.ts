import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import { PlaceStatus } from '../../../places/entities/place.entity';
import { PlaceNotFoundException } from '../../../places/exceptions/place.exceptions';
import { PlacesService } from '../../../places/services/places.service';
import {
  TRAVEL_AI,
  type TravelAiIntegration,
} from '../../interfaces/travel-ai.integration';
import { toAiCatalogPlacePayload } from '../../mappers/ai-catalog-place.mapper';

const QUEUE_NAME = 'ai-place-catalog-sync';
const QUEUE_PREFIX = 'datn-n7-travel-ai';

export interface PlaceCatalogSyncJob {
  placeId: string;
  operation: 'UPSERT' | 'DELETE';
  revision: number;
}

@Injectable()
export class PlaceCatalogSyncQueue implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlaceCatalogSyncQueue.name);
  private queue?: Queue<PlaceCatalogSyncJob>;
  private worker?: Worker<PlaceCatalogSyncJob>;
  private unsubscribe?: () => void;
  private lastRevision = 0;
  private closing = false;

  constructor(
    private readonly config: ConfigService,
    private readonly places: PlacesService,
    @Inject(TRAVEL_AI) private readonly ai: TravelAiIntegration,
  ) {}

  onModuleInit(): void {
    this.unsubscribe = this.places.registerCatalogChangeListener((event) => {
      void this.enqueuePlaceSync(event.placeId, event.operation);
    });
    if (this.shouldAutoConnect()) {
      this.getQueue();
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    this.unsubscribe?.();
    await this.queue?.close();
    await this.worker?.close();
  }

  nextRevision(): number {
    const now = Date.now();
    this.lastRevision = now > this.lastRevision ? now : this.lastRevision + 1;
    return this.lastRevision;
  }

  async enqueuePlaceSync(
    placeId: string,
    operation: 'UPSERT' | 'DELETE',
  ): Promise<void> {
    if (this.closing || !this.shouldAutoConnect()) return;
    const revision = this.nextRevision();
    try {
      const queue = this.getQueue();
      await queue.add(
        'sync-place',
        { placeId, operation, revision },
        {
          jobId: `place-${placeId}-${revision}`,
          attempts: 5,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: 500,
          removeOnFail: 1000,
        },
      );
    } catch (error) {
      this.logger.warn(
        `Failed to enqueue catalog sync for place ${placeId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async enqueueFullCatalogResync(batchSize = 200): Promise<number> {
    if (this.closing || !this.shouldAutoConnect()) return 0;
    const queue = this.getQueue();
    let offset = 0;
    let total = 0;
    for (;;) {
      const ids = await this.places.findAllActiveIds(batchSize, offset);
      if (!ids.length) break;
      await queue.addBulk(
        ids.map((placeId) => {
          const revision = this.nextRevision();
          return {
            name: 'sync-place',
            data: { placeId, operation: 'UPSERT' as const, revision },
            opts: {
              jobId: `resync-${placeId}-${revision}`,
              attempts: 5,
              backoff: { type: 'exponential', delay: 5000 },
              removeOnComplete: 500,
              removeOnFail: 1000,
            },
          };
        }),
      );
      total += ids.length;
      if (ids.length < batchSize) break;
      offset += batchSize;
    }
    this.logger.log(`Enqueued full AI catalog resync for ${total} places.`);
    return total;
  }

  async processJob(job: PlaceCatalogSyncJob): Promise<void> {
    if (!this.ai.syncCatalogPlace) return;

    if (job.operation === 'DELETE') {
      await this.ai.syncCatalogPlace({
        backendPlaceId: job.placeId,
        revision: job.revision,
        operation: 'TEXT_DELETE',
        place: null,
      });
      return;
    }

    let details;
    try {
      details = await this.places.findDetailsById(job.placeId);
    } catch (error) {
      if (error instanceof PlaceNotFoundException) {
        await this.ai.syncCatalogPlace({
          backendPlaceId: job.placeId,
          revision: job.revision,
          operation: 'TEXT_DELETE',
          place: null,
        });
        return;
      }
      throw error;
    }

    const externalPlaceId =
      details.place.sourceProvider === 'AI_CATALOG' &&
      details.place.externalProviderId?.trim()
        ? details.place.externalProviderId.trim()
        : null;

    if (
      details.place.status !== PlaceStatus.ACTIVE ||
      details.place.deletedAt
    ) {
      await this.ai.syncCatalogPlace({
        backendPlaceId: details.place.id,
        externalPlaceId,
        revision: job.revision,
        operation: 'TEXT_DELETE',
        place: null,
      });
      return;
    }

    const payload = toAiCatalogPlacePayload(details);
    if (!payload) {
      this.logger.warn(
        `Skipping AI catalog sync for place ${details.place.id}: missing required name or city.`,
      );
      return;
    }

    await this.ai.syncCatalogPlace({
      backendPlaceId: details.place.id,
      externalPlaceId,
      revision: job.revision,
      operation: 'TEXT_UPSERT',
      place: payload,
    });
  }

  private shouldAutoConnect(): boolean {
    if (
      process.env.NODE_ENV === 'test' ||
      this.config.get<string>('NODE_ENV') === 'test'
    ) {
      return false;
    }
    const host = this.config.get<string>('REDIS_HOST')?.trim();
    const apiKey = this.config.get<string>('AI_API_KEY')?.trim();
    return Boolean(host && apiKey);
  }

  private getQueue(): Queue<PlaceCatalogSyncJob> {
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
    this.queue = new Queue<PlaceCatalogSyncJob>(QUEUE_NAME, {
      prefix: QUEUE_PREFIX,
      connection: {
        ...connection,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
      },
    });
    this.worker = new Worker<PlaceCatalogSyncJob>(
      QUEUE_NAME,
      async ({ data }) => {
        await this.processJob(data);
      },
      {
        prefix: QUEUE_PREFIX,
        concurrency: 2,
        connection: { ...connection, maxRetriesPerRequest: null },
      },
    );
    this.queue.on('error', () => {
      this.logger.warn('AI place catalog sync queue is unavailable.');
    });
    this.worker.on('error', () => {
      this.logger.warn('AI place catalog sync worker is unavailable.');
    });
    this.worker.on('failed', (job, err) => {
      this.logger.warn(
        `AI place catalog sync failed for ${job?.data.placeId ?? 'unknown'}: ${err.message}`,
      );
    });
    return this.queue;
  }
}
