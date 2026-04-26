# DECISIONS.md — Active Decisions Index

> Each entry is a decided, still-active choice. Superseded entries move to `DECISIONS_ARCHIVE.md`.
> Format per entry: **ID · Title · Status · Date · Summary · Tradeoff**

---

## D-001 · authorCountry field on Book

**Status:** Active  
**Date:** 2026-04-23  
**Context:** The assignment spec defines `author: string` only. The feed algorithm must rank books by author's country of origin. A free-text author string cannot be indexed, compared, or used in a MongoDB aggregation pipeline at scale.  
**Decision:** Add `authorCountry: string` (ISO 3166-1 alpha-2, 2-char, uppercase) as a first-class field on the `Book` model. Seeded alongside books. Validated by Joi (`.length(2).uppercase()`).  
**Tradeoff:** Minor spec deviation, but the feed requirement is unsatisfiable without it at any meaningful scale. Documented in README.  

---

## D-002 · Feed pipeline runs entirely inside MongoDB (two-pass aggregation)

**Status:** Active  
**Date:** 2026-04-23  
**Context:** Feed must rank books by country-match + weighted pages/age, then paginate over potentially millions of books. Loading records into Node.js is not acceptable. The original `$facet` pipeline materialised all matching books into a RAM array, then exploded it back with `$unwind` — 11 stages of hard-to-follow structural overhead.  
**Decision:** Two-pass aggregation inside MongoDB. **Pass 1:** `$group` across the user's visible books to get `minPages`, `maxPages`, `minDate`, `maxDate` — returns exactly 1 document. **Pass 2:** uses those bounds as JS numeric literals in a clean 6-stage pipeline: `$match → $addFields (isSameCountry + score) → $sort → $skip → $limit → $project`. No `$facet`, no `$unwind`, no `$replaceRoot`. Node.js receives only the requested page.  
**Tradeoff:** Two DB round-trips instead of one, but each is cheap (pass 1 scans with no output fan-out; pass 2 is a standard indexed query). Scores are relative to the user's current visible book set — semantically correct for a recommendation feed and far cheaper than materialising everything into a single pipeline stage.  

---

## D-003 · ICacheProvider abstraction with environment-driven wiring

**Status:** Active  
**Date:** 2026-04-23  
**Context:** Feed caching must work in two modes: per-instance in-memory (no infra dependency, good for dev/single-node) and shared Redis (required for horizontal scale). Rate limiting has the same split.  
**Decision:** Define `ICacheProvider` interface (`get/set/del/delByPrefix`). Implement `MemoryCacheProvider` (in-process Map + TTL) and `RedisCacheProvider` (ioredis). Composition root (`src/index.ts`) inspects `REDIS_URL` env var and wires the appropriate provider. No service or middleware knows which provider is active.  
**Tradeoff:** `MemoryCacheProvider` gives per-instance caches with no coordination — cache misses are more frequent on multi-instance deployments. Documented tradeoff; Redis resolves it when `REDIS_URL` is set.  

---

## D-004 · Stateless JWT access tokens (no per-request DB lookup)

**Status:** Active  
**Date:** 2026-04-23  
**Context:** Each app instance must authenticate requests without coordination. A DB lookup per request creates latency, a shared-state dependency, and a bottleneck at scale.  
**Decision:** Access tokens are JWT HS256, 15-minute TTL. Auth middleware verifies signature and expiry only — no DB read. Refresh tokens are stored in MongoDB and validated only on `POST /auth/refresh`. Logout deletes the refresh token document.  
**Tradeoff:** A compromised access token remains valid for up to 15 minutes after logout. Production mitigation: store `jti` (JWT ID) in a Redis blacklist and check on each request. Not implemented here — documented in README.  

---

## D-005 · ETag computation lives in FeedService, not BookRepository

**Status:** Active  
**Date:** 2026-04-23  
**Context:** Initial implementation computed ETags (SHA-256 hash of books JSON) inside `BookRepository`. This was a layer violation — ETags are an HTTP caching concern, not a persistence concern.  
**Decision:** `FeedResult` contract returns `{ books }` only. `FeedService` owns ETag computation (`_computeEtag`) and cache key management. `feedCacheMiddleware` reads the ETag from the service result and handles `If-None-Match` / 304 logic.  
**Tradeoff:** None — this is the correct layering. The refactor also makes `BookRepository` easier to test and reuse.  

---

## D-006 · Bad ObjectId returns 400, not 404

**Status:** Active  
**Date:** 2026-04-23  
**Context:** When a client passes a malformed ID (e.g. `GET /books/bad-id`), the original code returned `null` from the repository and the service converted that to `NotFoundError` (404). HTTP semantics distinguish "your input is malformed" (400) from "the resource doesn't exist" (404).  
**Decision:** `BooksService.findById/update/delete` call `Types.ObjectId.isValid(id)` first. A malformed ID throws `ValidationError` (400) before reaching the repository. A valid-format ID that yields no document throws `NotFoundError` (404).  
**Tradeoff:** None.  

---

## D-007 · Pagination limit clamped in controller, not in Joi schema

**Status:** Active  
**Date:** 2026-04-23  
**Context:** Joi `paginationSchema` originally had `.max(100)` on `limit`, rejecting values > 100 with a 400 error. The design intent is to accept any positive integer and silently clamp to `feedMaxLimit` (100), so clients don't need to know the server's internal cap.  
**Decision:** Removed `.max(100)` from the Joi schema. Controller applies `Math.min(limit, config.feedMaxLimit)`. FeedService applies the same clamp internally as a safety net.  
**Tradeoff:** Clients sending `limit=999` get back `limit: 100` in the response — they learn the effective limit from the response shape rather than an error.  

---

## D-008 · Idempotent seed using upsert

**Status:** Active  
**Date:** 2026-04-23  
**Context:** With `--scale app=3`, all three instances start and run the seed concurrently (when `SEED_ON_START=true`). A non-idempotent seed would produce duplicate or conflicting data.  
**Decision:** All seed operations use `findOneAndUpdate({ ...matcher }, { ...data }, { upsert: true })`. Concurrent upserts on the same document are safe — last write wins on non-conflicting fields; unique indexes prevent duplicates.  
**Tradeoff:** Seed does not detect or report stale data (e.g. a renamed library). Production path: versioned `migrate-mongo` migrations run once in CI before deploy.  

---

## D-009 · Nginx depends on app healthcheck before routing traffic

**Status:** Active  
**Date:** 2026-04-23  
**Context:** Nginx started before the app was ready, causing `host not found in upstream app:3000` errors on boot.  
**Decision:** Added `GET /api/health` endpoint to the app (returns `{ status: "ok" }`). Docker healthcheck polls it. `nginx` service has `depends_on: app: condition: service_healthy` — Nginx only starts once all app instances pass the healthcheck.  
**Tradeoff:** Slightly longer cold-start time. Correctness over speed on startup.  

---

## D-010 · Separate Redis namespaces for global and login rate limits

**Status:** Active  
**Date:** 2026-04-23  
**Context:** Global request limiting and login-specific brute-force limiting originally shared one Redis store namespace. In scaled deployments, `/auth/login` requests incremented the same logical key for both policies, causing premature throttling and misleading E2E failures.  
**Decision:** Keep both rate-limit policies active, but instantiate separate `RedisRateLimitStore` instances with distinct prefixes: `rl:global:` and `rl:login:`. The app-wide middleware uses the global store; the login route uses the login store.  
**Tradeoff:** Slightly more wiring in the composition root, but correct independent counters with the same Redis connection.  

---

## D-011 · Centralized error catalog with business mapping in services

**Status:** Active  
**Date:** 2026-04-23  
**Context:** Error codes and messages were previously scattered across middleware, services, providers, and the generic error handler. The Mongoose provider also threw business-specific conflict errors, coupling persistence behavior to business semantics.  
**Decision:** Centralize application error codes, HTTP statuses, and default messages in one error catalog. Providers throw generic infrastructure-shaped errors (for example `DuplicateKeyError`), while services translate them into business-specific `AppError`s such as `BOOK_TITLE_EXISTS`.  
**Tradeoff:** Slightly more indirection, but cleaner SOLID boundaries: providers stay vendor-focused and business meaning lives in services.  

---

## D-012 · Cache only feed responses and invalidate globally on book writes

**Status:** Active  
**Date:** 2026-04-23  
**Context:** The assignment needs a fast algorithmic feed, but not server-side auth/session state. Selective per-user invalidation for overlapping library memberships is more complex than the assignment justifies.  
**Decision:** Keep auth fully stateless; do not cache session/authorization state. Cache only `GET /feed` responses using `feed:{userId}:{page}:{limit}`. After any successful book create/update/delete, invalidate all feed cache via `feed:*` to guarantee freshness on the next feed read.  
**Tradeoff:** Book writes clear feed cache for every user, which is less efficient than targeted invalidation, but it is simple, correct, and easy to explain for assignment scope.  

---

## D-013 · Feed scoring weights live in a pure policy constant

**Status:** Active  
**Date:** 2026-04-23  
**Context:** The feed formula weights (80% pages, 20% age) are spec-defined business constants. Embedding them as bare numeric literals inside the MongoDB aggregation in `BookRepository` would make the algorithm invisible to tests and reviewers.  
**Decision:** `src/policies/feed-ranking.policy.ts` exports `FEED_SCORING = { pageWeight: 0.8, ageWeight: 0.2 }`. The repository imports these constants and splices them directly into the `$addFields` score expression. The policy has dedicated unit tests that verify the weights sum to 1 and match the spec.  
**Tradeoff:** None — the repository is the correct place for the aggregation, and the policy is the correct place for the constants. No write-path overhead (unlike the previous approach that precomputed fields on save).  
