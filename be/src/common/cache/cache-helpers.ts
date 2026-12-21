import { createHash } from 'node:crypto';
import type { Logger } from '@nestjs/common';
import type { Cache } from 'cache-manager';

export function hashCacheKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

/**
 * Fail-open Redis cache read. Returns `undefined` on cache miss or Redis error
 * so callers seamlessly fall back to PostgreSQL / upstream APIs.
 */
export async function safeCacheGet<T>(
  cache: Cache | undefined,
  key: string,
  logger: Logger,
): Promise<T | undefined> {
  if (!cache) return undefined;
  try {
    return await cache.get<T>(key);
  } catch (error) {
    logger.warn(
      `Cache GET failed for key "${key}": ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/**
 * Fail-open Redis cache write. Silently logs and continues if Redis is unavailable.
 */
export async function safeCacheSet<T>(
  cache: Cache | undefined,
  key: string,
  value: T,
  ttlMs: number,
  logger: Logger,
): Promise<void> {
  if (!cache || ttlMs <= 0) return;
  try {
    await cache.set(key, value, ttlMs);
  } catch (error) {
    logger.warn(
      `Cache SET failed for key "${key}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function safeCacheDel(
  cache: Cache | undefined,
  key: string,
  logger: Logger,
): Promise<void> {
  if (!cache) return;
  try {
    await cache.del(key);
  } catch (error) {
    logger.warn(
      `Cache DEL failed for key "${key}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
