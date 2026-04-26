if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config();
}

import { config } from './config';
import { MongoProvider, JwtProvider, BookRepository, UserRepository, MemoryCacheProvider, RedisCacheProvider, RedisRateLimitStore, createRedisClient } from './providers';
import { ICacheProvider } from './contracts';
import { AuthService, BooksService, FeedService } from './services';
import { AuthController, BooksController } from './api/controllers';
import { createApp } from './api/app';
import { seed } from './scripts/seed';

async function bootstrap(): Promise<void> {
  const mongoProvider = new MongoProvider();
  await mongoProvider.connect();

  if (config.seedOnStart) await seed();

  // Redis is optional — when REDIS_URL is set, all instances share rate limits + feed cache.
  // Without Redis, rate limits are per-instance and feed cache is per-instance (HTTP ETags still work client-side).
  let cache: ICacheProvider;
  let globalRateLimitStore = undefined;
  let loginRateLimitStore = undefined;

  if (config.redisUrl) {
    const redis = createRedisClient(config.redisUrl);
    await redis.connect();
    console.log('Redis connected — shared rate limiting and feed cache enabled');
    cache = new RedisCacheProvider(redis);
    globalRateLimitStore = new RedisRateLimitStore(redis, 'rl:global:');
    loginRateLimitStore = new RedisRateLimitStore(redis, 'rl:login:');
  } else {
    console.log('Redis not configured — using in-memory cache (per-instance)');
    cache = new MemoryCacheProvider();
  }

  const jwtProvider = new JwtProvider();
  const bookRepository = new BookRepository();
  const userRepository = new UserRepository();

  const authService = new AuthService(userRepository, jwtProvider);
  const feedService = new FeedService(bookRepository, cache);
  const booksService = new BooksService(bookRepository, feedService);

  const authController = new AuthController(authService);
  const booksController = new BooksController(booksService, feedService);

  const app = createApp(
    authController,
    booksController,
    jwtProvider,
    globalRateLimitStore,
    loginRateLimitStore
  );

  app.listen(config.port, () => {
    console.log(`Server running on port ${config.port} [${config.nodeEnv}]`);
  });
}

bootstrap().catch((err) => {
  console.error('Bootstrap failed:', err);
  process.exit(1);
});
