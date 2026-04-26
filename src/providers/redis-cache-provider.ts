import Redis from 'ioredis';
import { ICacheProvider } from '../contracts';
import type { Store, ClientRateLimitInfo, Options } from 'express-rate-limit';

export class RedisCacheProvider implements ICacheProvider {
  constructor(private readonly _redis: Redis) {}

  public async get(key: string): Promise<string | null> {
    return this._redis.get(key);
  }

  public async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this._redis.set(key, value, 'EX', ttlSeconds);
  }

  public async del(key: string): Promise<void> {
    await this._redis.del(key);
  }

  public async delByPrefix(prefix: string): Promise<void> {
    // SCAN instead of KEYS to avoid blocking Redis on large keyspaces
    let cursor = '0';
    do {
      const [next, keys] = await this._redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
      cursor = next;
      if (keys.length > 0) await this._redis.del(...keys);
    } while (cursor !== '0');
  }
}

// Rate limit store backed by the same Redis connection.
// Implements the express-rate-limit Store interface.
export class RedisRateLimitStore implements Store {
  private _windowMs = 0;

  constructor(
    private readonly _redis: Redis,
    private readonly _prefix = 'rl:'
  ) {}

  public init(options: Options): void {
    this._windowMs = options.windowMs;
  }

  public async increment(key: string): Promise<ClientRateLimitInfo> {
    const redisKey = this._prefix + key;
    const ttlSeconds = Math.ceil(this._windowMs / 1000);

    const [[, hits], [, ttl]] = (await this._redis
      .pipeline()
      .incr(redisKey)
      .ttl(redisKey)
      .exec()) as [[null, number], [null, number]];

    if (ttl === -1) await this._redis.expire(redisKey, ttlSeconds);

    const resetTime = new Date(Date.now() + (ttl > 0 ? ttl * 1000 : this._windowMs));
    return { totalHits: hits, resetTime };
  }

  public async decrement(key: string): Promise<void> {
    await this._redis.decr(this._prefix + key);
  }

  public async resetKey(key: string): Promise<void> {
    await this._redis.del(this._prefix + key);
  }
}

export function createRedisClient(url: string): Redis {
  return new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    enableOfflineQueue: false,
  });
}
