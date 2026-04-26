# BRAIN.md — System Truth (NOW)

> Single source of truth for current architecture, boundaries, and guarantees.
> Updated at the end of every meaningful session. Superseded facts go to `DECISIONS_ARCHIVE.md`.

---

## System Identity

**Name:** Book Management API
**Purpose:** RESTful API for managing library books with ranked personalised feed, JWT auth, and horizontal scalability.
**Runtime:** Node.js 20 + Express + TypeScript (strict)
**Storage:** MongoDB 7 (Mongoose ODM)
**Cache / Rate-limit store:** Redis 7 (optional — injected at composition root via `REDIS_URL` env var)
**Reverse proxy / LB:** Nginx (round-robin, Docker internal DNS)

---

## Layer Map

```
src/
  api/
    controllers/     HTTP mapping only — no business logic
    middleware/      authenticate, validate (Joi), error-handler, rate-limiter, feed-cache
    routes/          wires middleware + controllers; owns Joi schemas
    app.ts           Express factory (accepts optional rateLimitStore)
  config/            All typed env vars with defaults (single import everywhere)
  contracts/         Interfaces only — IBookRepository, IUserRepository,
                     IJwtProvider, ICacheProvider, IFeedCacheInvalidator
  models/            Mongoose schemas + TypeScript interfaces (Book, User, Library, RefreshToken)
  policies/          Pure business algorithms — fixed feed scoring constants + derivation
  providers/
    mongoose/        BookRepository, UserRepository — DB I/O only
    memory-cache-provider.ts   in-process Map with per-entry TTL
    redis-cache-provider.ts    ioredis adapter; also exports RedisRateLimitStore
    mongo-provider.ts          connect with poolSize + writeConcern from env
    jwt-provider.ts            sign + verify; explicit { algorithms: ['HS256'] }
  services/          AuthService, BooksService, FeedService — all business logic lives here
  scripts/           seed.ts — idempotent upserts (findOneAndUpdate + upsert:true)
  utils/             AppError hierarchy, clock
  index.ts           Composition root — wires everything, decides Redis vs Memory
```

---

## Data Model

| Collection     | Key fields                                                               | Notes                                        |
|----------------|--------------------------------------------------------------------------|----------------------------------------------|
| libraries      | name, location                                                           | —                                            |
| users          | username (UK), passwordHash, country, libraries[], role (user/admin)    | bcrypt hash; libraries = ObjectId refs       |
| books          | title, author, authorCountry, publishedDate, pages, library (FK), feedPageScore*, feedPublishedYear* | `*` internal feed fields; hidden from normal queries |
| refreshtokens  | userId, token (UK), expiresAt                                            | deleted on logout                            |

**Book indexes (3):**
1. `{ library: 1 }` — primary filter
2. `{ library: 1, authorCountry: 1, feedPageScore: -1, feedPublishedYear: 1 }` — feed scan locality
3. `{ library: 1, title: 1 }, unique` — integrity + dedup

---

## Auth Flow

- **Access token:** JWT HS256, 15 min. Middleware verifies signature + expiry — no DB lookup per request → stateless, scales to N instances.
- **Authorization source:** `country`, `libraries[]`, and `role` are embedded in the access token. Book changes do not require re-login; membership changes are visible only after token refresh/re-login.
- **Refresh token:** stored in `refreshtokens` collection, 7 days. `POST /auth/refresh` validates → issues new access token. `POST /auth/logout` deletes record.
- **Tradeoff:** compromised access token remains valid up to 15 min post-logout. Production mitigation: Redis `jti` blacklist (not implemented — documented).

---

## Feed Algorithm

Runs entirely inside MongoDB, but no longer uses subset-relative `$facet` normalisation. The write path stores two tiny internal fields on every book:

- `feedPageScore` — pages normalised once with a fixed cap of 2000 pages
- `feedPublishedYear` — UTC year extracted from `publishedDate`

The feed query then stays short and predictable:

```
$match      { library: { $in: user.libraries } }
$addFields  isSameCountry, ageScore, rankingScore
$sort       { isSameCountry: -1, rankingScore: -1, pages: -1, publishedDate: 1, _id: 1 }
$skip/$limit
$project    clean output, internals stripped
```

Scoring:
- pages = 80% using `feedPageScore`
- age = 20% using `min(currentYear - feedPublishedYear, 100) / 100`
- legacy docs without the internal fields still work via `$ifNull` fallback to raw `pages` / `publishedDate`

This keeps the algorithm easy to explain, avoids per-request min/max scans, and still ranks over the user's full visible book set.

---

## Caching — Feed

- **Key:** `feed:{userId}:{page}:{limit}`
- **TTL:** `FEED_CACHE_TTL_SECONDS` (default 60 s)
- **ETag:** SHA-256 of serialised books, first 16 hex chars, quoted (`"abc123..."`)
- **304 path:** client sends `If-None-Match`; middleware compares → returns 304 with no body
- **Cache-Control:** `private, max-age=60` on every 200 response
- **Scope:** only the feed is cached. Auth/session state is not cached server-side.
- **Provider:** `MemoryCacheProvider` (per-instance) when no `REDIS_URL`; `RedisCacheProvider` (shared across all instances) when `REDIS_URL` is set
- **Invalidation:** successful `POST/PATCH/DELETE /books` invalidates all feed cache entries via `FeedService.invalidateAllFeeds()` → `feed:*` (uses `SCAN` on Redis, key iteration on Memory)

---

## Rate Limiting

- **Global:** 100 req / 15 min per IP
- **Login endpoint:** 10 req / 15 min per IP (brute-force protection)
- **Store:** `MemoryStore` (per-instance counters) without `REDIS_URL`; `RedisRateLimitStore` (shared counters, INCR pipeline) with `REDIS_URL`
- **Factory:** `createRateLimiter(store?)` — store injected from composition root

---

## Horizontal Scale

| Concern              | Current implementation                                      | Production upgrade path                          |
|----------------------|-------------------------------------------------------------|--------------------------------------------------|
| DB connections       | Mongoose pool per instance (`MONGO_POOL_SIZE`, default 10) | Lower pool to 5/instance; add `mongos` proxy     |
| Feed cache           | Shared via Redis (`REDIS_URL` set in docker-compose)        | Already production-ready with Redis              |
| Rate limiting        | Shared via Redis (same wiring)                              | Already production-ready with Redis              |
| Write coherence      | Single `mongod` in compose; all instances share it          | Replica set: `writeConcern: majority` + `readPreference: secondaryPreferred` |
| Seed idempotency     | `findOneAndUpdate + upsert:true` — safe for N concurrent instances | Versioned `migrate-mongo` migrations in CI/CD |
| Load balancing       | Nginx round-robin via Docker internal DNS (`app:3000`)      | Kubernetes Ingress / AWS ALB                     |

`docker-compose up --scale app=3` works out of the box.

---

## Error Contract

All error responses: `{ error: { code: string, message: string } }`

| Condition                          | HTTP | code                          |
|------------------------------------|------|-------------------------------|
| Joi validation                     | 400  | VALIDATION_ERROR              |
| Bad ObjectId                       | 400  | INVALID_ID_FORMAT             |
| Wrong credentials                  | 401  | INVALID_CREDENTIALS           |
| Bad / expired access token         | 401  | INVALID_OR_EXPIRED_TOKEN      |
| Missing/malformed auth header      | 401  | MISSING_OR_MALFORMED_AUTH_HEADER |
| Non-member library access          | 403  | LIBRARY_ACCESS_FORBIDDEN      |
| Book not found                     | 404  | BOOK_NOT_FOUND                |
| Duplicate title in same library    | 409  | BOOK_TITLE_EXISTS             |
| Unhandled                          | 500  | INTERNAL_ERROR                |

---

## Security

- `helmet()` — removes `X-Powered-By`, sets `X-Content-Type-Options`, `X-Frame-Options`, etc.
- JWT verify: `{ algorithms: ['HS256'] }` explicit — prevents `alg: none` attack
- Docker: `USER node` (non-root)
- All secrets via env vars (never hardcoded)
- Rate limiting on login endpoint (brute-force)

---

## Test Coverage

| Suite                              | Type        | Count |
|------------------------------------|-------------|-------|
| FeedRankingPolicy                  | Unit        | 2     |
| BooksService                       | Unit        | 11    |
| FeedService                        | Unit        | 5     |
| Books routes (integration)         | Integration | 10    |
| Feed route (integration)           | Integration | 5     |
| E2E script (`scripts/e2e-test.js`) | E2E (HTTP)  | 112   |

Run: `npm test` (unit + integration), `npm run test:e2e:docker` (E2E against Docker stack)

---

## Environment Variables

| Var                      | Default              | Effect                                      |
|--------------------------|----------------------|---------------------------------------------|
| `PORT`                   | 3000                 | HTTP port                                   |
| `MONGO_URI`              | —                    | MongoDB connection string                   |
| `MONGO_POOL_SIZE`        | 10                   | Mongoose pool size                          |
| `JWT_SECRET`             | —                    | HMAC secret for all tokens                  |
| `JWT_ACCESS_EXPIRES_IN`  | 15m                  | Access token lifetime                       |
| `JWT_REFRESH_EXPIRES_IN` | 7d                   | Refresh token lifetime                      |
| `REDIS_URL`              | (unset)              | When set: enables shared Redis cache + rate limit |
| `FEED_CACHE_TTL_SECONDS` | 60                   | Feed cache TTL                              |
| `RATE_LIMIT_MAX`         | 100                  | Global rate limit per window                |
| `RATE_LIMIT_LOGIN_MAX`   | 10                   | Login rate limit per window                 |
| `RATE_LIMIT_WINDOW_MS`   | 900000               | Rate limit window (15 min)                  |
| `SEED_ON_START`          | false                | Run idempotent seed on startup              |
