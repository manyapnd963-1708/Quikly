import Redis from "ioredis";
import { logger } from "./logger";

let redisClient: Redis | null = null;

export function getRedisClient(): Redis {
  if (!redisClient) {
    const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });

    redisClient.on("connect", () => {
      logger.info("Redis connected");
    });

    let _lastRedisWarn = 0;
    redisClient.on("error", () => {
      const now = Date.now();
      if (now - _lastRedisWarn > 60000) {
        logger.warn("Redis unavailable - running in degraded mode (DB-only)");
        _lastRedisWarn = now;
      }
    });
  }
  return redisClient;
}

export async function getCache<T>(key: string): Promise<T | null> {
  try {
    const redis = getRedisClient();
    const val = await redis.get(key);
    if (!val) return null;
    return JSON.parse(val) as T;
  } catch {
    return null;
  }
}

export async function setCache(
  key: string,
  value: unknown,
  ttlSeconds = 300,
): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
  }
}

export async function deleteCache(key: string): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.del(key);
  } catch {
  }
}

export async function deleteCachePattern(pattern: string): Promise<void> {
  try {
    const redis = getRedisClient();
    const keys = await redis.keys(pattern);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } catch {
  }
}

export async function getInventoryFromCache(
  storeId: number,
  productId: number,
): Promise<number | null> {
  try {
    const redis = getRedisClient();
    const val = await redis.get(`inv:${storeId}:${productId}`);
    if (val === null) return null;
    return parseInt(val, 10);
  } catch {
    return null;
  }
}

export async function setInventoryCache(
  storeId: number,
  productId: number,
  qty: number,
): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.set(`inv:${storeId}:${productId}`, qty.toString(), "EX", 60);
  } catch {
  }
}

export async function decrementInventoryCache(
  storeId: number,
  productId: number,
  amount: number,
): Promise<number | null> {
  try {
    const redis = getRedisClient();
    const key = `inv:${storeId}:${productId}`;
    const result = await redis.decrby(key, amount);
    await redis.expire(key, 60);
    return result;
  } catch {
    return null;
  }
}

export async function incrementInventoryCache(
  storeId: number,
  productId: number,
  amount: number,
): Promise<void> {
  try {
    const redis = getRedisClient();
    const key = `inv:${storeId}:${productId}`;
    await redis.incrby(key, amount);
    await redis.expire(key, 60);
  } catch {
  }
}

export async function acquireLock(
  key: string,
  ttlSeconds = 30,
): Promise<boolean> {
  try {
    const redis = getRedisClient();
    const result = await redis.set(
      `lock:${key}`,
      "1",
      "EX",
      ttlSeconds,
      "NX",
    );
    return result === "OK";
  } catch {
    return true;
  }
}

export async function releaseLock(key: string): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.del(`lock:${key}`);
  } catch {
  }
}
