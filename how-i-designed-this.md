# How I Designed This

A concise, evidence-based walkthrough of every key design choice in this API — what I picked, why, and what I gave up.

---

## 1. The Goal

A production-grade REST API for managing books across libraries, with JWT auth and an algorithmic recommendation feed. Must scale horizontally (multiple app instances behind a load balancer), which is the forcing function for almost every architectural decision below.

---

## 2. Layer Architecture (N-Tier)

```
HTTP request
    │
    ▼
[API Layer]        controllers/  — HTTP mapping only. No business logic.
                   middleware/   — auth, validation, rate limiting, feed cache
                   routes/       — Joi schema validation
    │
    ▼
[Service Layer]    AuthService, BooksService, FeedService
                   — owns all business rules, invariants, and error semantics
    │
    ▼
[Contract Layer]   src/contracts/  — interfaces only (IBookRepository, ICacheProvider, …)
                   — the seam between business logic and infrastructure
    │
    ▼
[Provider Layer]   BookRepository, UserRepository, JwtProvider, CacheProvider
                   — vendor adapters: MongoDB, JWT, Redis, MemoryCache
    │
    ▼
[Model Layer]      src/models/  — Mongoose schemas + TypeScript interfaces
```

**Key rule:** services import contracts, never concrete providers. The only place that knows which provider is active is `src/index.ts` (the composition root). This means swapping Redis for Memcached, or MongoDB for Postgres, touches only the composition root and one provider file.

Evidence: `BooksService` takes `IBookRepository` and `IFeedCacheInvalidator` as constructor arguments. It has no import of `BookRepository` or any Mongoose type.

---

## 3. The Feed Algorithm

### The problem
Books must be ranked by: (1) author country matches user's country; (2) within each group, 80% pages weight + 20% age weight — normalized, not absolute.

### Why normalization matters
A fixed-cap approach (e.g. "divide pages by 2000") is brittle — it silently breaks for any book outside that cap and produces scores that have no meaningful relationship to each other. Relative normalization (min/max across the user's actual collection) means every score is meaningful relative to the books a specific user can see.

### Two-pass aggregation
All ranking stays inside MongoDB. Node.js receives only the requested page.

**Pass 1** — one `$group` across the user's visible books:
```
minPages, maxPages, minDate, maxDate → 1 document returned
```

**Pass 2** — 6-stage pipeline using those bounds as literals:
```
$match → $addFields (isSameCountry + score) → $sort → $skip → $limit → $project
```

Score formula:
```
score = 0.8 × (pages − minPages) / pageRange
      + 0.2 × (publishedDate − minDate) / dateRange
```

`$subtract(Date, Date)` natively returns milliseconds in MongoDB — no `$toLong` needed.

**Why not `$facet`?** The previous implementation used a single `$facet` pipeline. It sounds like one DB round-trip, but `$facet` materialises ALL matching books into a RAM array, then `$unwind` explodes it back into individual documents. That is structurally worse than two passes at scale, and it produced 11 pipeline stages (4 of which did zero business logic — just undoing `$facet`'s shape). Two passes: 8 stages, every stage has one clear purpose.

**Zero-guard:** `pageRange = maxPages - minPages || 1` prevents division by zero when all books have identical page counts. Scores all become 0, which is correct (all books tie).

---

## 4. The `authorCountry` Design Decision

The spec defines `author: string`. The feed algorithm must compare author nationality to user nationality.

You cannot: index a free-text field for country lookups, reliably parse a country from an author name, or run this comparison efficiently at scale without a dedicated field.

Decision: add `authorCountry: string` (2-char ISO) as a first-class field on `Book`. Validated by Joi, indexed in the compound feed index `{ library, authorCountry, pages }`, seeded alongside books.

Tradeoff: minor spec deviation, but the feed requirement is unsatisfiable without it.

---

## 5. Authentication

**Stateless JWT (HS256), 15-minute access tokens.**

The horizontal scale requirement (N instances, no shared session store) makes stateful session tokens a non-starter. Each instance verifies the JWT signature and expiry independently — zero coordination, zero DB reads per request.

**Refresh flow:** Long-lived refresh tokens stored in MongoDB. `POST /auth/refresh` validates the token, issues a new access token. `POST /auth/logout` deletes the refresh document.

**Known tradeoff:** A compromised access token remains valid for up to 15 minutes post-logout (JWT cannot be "un-signed"). Production path: store `jti` (JWT ID) in a Redis blacklist and check on every request. Not implemented here — documented.

**Security hardening:** JWT `verify` is called with explicit `{ algorithms: ['HS256'] }` — prevents the `alg: none` attack where a token with a stripped signature is accepted.

---

## 6. Caching Strategy

**What is cached:** `GET /feed` responses only. Keyed by `feed:{userId}:{page}:{limit}`. TTL: 60 seconds.

**Cache invalidation:** Any successful book create, update, or delete calls `invalidateAllFeeds()` → deletes all `feed:*` keys. Simple, correct, and easy to explain. Tradeoff: slightly over-invalidates (a book change in Library A clears feeds for Library B members too), but the assignment scope doesn't justify selective per-library invalidation.

**ETag / 304:** `FeedService` computes a SHA-256 hash of the response body. The HTTP middleware writes `ETag` and `Cache-Control: private, max-age=60` on every response. On subsequent requests, `If-None-Match` is compared — if it matches, the client gets `304 Not Modified` and skips re-reading the body entirely. This is the outer cache layer (client-side); the inner layer is the server-side cache above.

**Two cache providers, same interface:**

| Provider | When used | Tradeoff |
|---|---|---|
| `MemoryCacheProvider` | `REDIS_URL` not set | Per-instance — different instances may have different cached pages |
| `RedisCacheProvider` | `REDIS_URL` is set | Shared across all instances — consistent invalidation |

`FeedService` takes `ICacheProvider` — it has no knowledge of which is active.

---

## 7. Horizontal Scale

| Concern | This implementation | Why it's safe |
|---|---|---|
| Auth state | Stateless JWT | Each instance verifies independently |
| DB connections | Mongoose pool, `MONGO_POOL_SIZE` env (default 10) | `--scale app=3` × 10 = 30 connections — within safe range |
| Feed cache | Shared via Redis when `REDIS_URL` is set | Without Redis, ETags still give client-side coherence |
| Rate limiting | Separate Redis key namespaces: `rl:global:` and `rl:login:` | Independent counters prevent login limits consuming global quota |
| Write coherence | Single MongoDB in Docker Compose | Production path: replica set with `writeConcern: majority` |
| Seed | `findOneAndUpdate` with `upsert: true` everywhere | N concurrent instances seeding simultaneously produce no duplicates |

**Why separate rate-limit namespaces?** If both the global limiter and the login limiter shared one Redis key, a login request would hit both counters simultaneously. At 10 login attempts, the global counter (limit: 100) would not be exhausted, but semantically the two policies should be independent. Separate `rl:global:` and `rl:login:` prefixes keep them cleanly isolated.

---

## 8. Error Handling

Centralized error hierarchy. Services throw typed errors; a single Express error middleware converts them to JSON:

```
AppError (base)
  ├── ValidationError   → 400  (malformed input, bad ObjectId)
  ├── UnauthorizedError → 401  (missing/invalid JWT)
  ├── ForbiddenError    → 403  (valid user, wrong library)
  ├── NotFoundError     → 404  (book not found)
  └── ConflictError     → 409  (duplicate title in same library)

Mongoose ValidationError → 400
Mongoose CastError        → 400  (bad ObjectId from DB layer)
MongoServerError 11000    → DuplicateKeyError (provider-level) → ConflictError (service-level)
Unhandled                 → 500 + stack logged
```

**Bad ObjectId returns 400, not 404.** `BooksService.findById/update/delete` calls `Types.ObjectId.isValid(id)` before touching the repository. Malformed IDs are an input error (400), not a "not found" (404).

**Provider/service error mapping:** `BookRepository` throws `DuplicateKeyError` (infrastructure-shaped). `BooksService` catches it and re-throws `ConflictError(BOOK_TITLE_EXISTS)` (business-shaped). Providers stay vendor-focused; meaning lives in services.

---

## 9. Data Model

```typescript
Book {
  title: string           // unique per library (compound unique index)
  author: string
  authorCountry: string   // 2-char ISO — feeds the ranking algorithm
  publishedDate: Date
  pages: number
  library: ObjectId       // FK to Library
}
```

**Indexes:**

| Index | Purpose |
|---|---|
| `{ library: 1 }` | Primary filter on all queries |
| `{ library: 1, authorCountry: 1, pages: -1 }` | Feed scan locality — both passes |
| `{ library: 1, title: 1 }` unique | Duplicate-title integrity |
| `{ username: 1 }` unique (users) | Login lookup |

**No precomputed feed fields on the document.** An earlier iteration precomputed `feedPageScore` and `feedPublishedYear` at write time (fixed-cap normalization). These were removed because: (1) fixed-cap scores are semantically incorrect for a relative ranking; (2) they added write complexity for no correctness gain; (3) the two-pass aggregation computes better scores on-the-fly with negligible overhead at the page sizes this assignment targets.

---

## 10. Testing

32 tests across 5 files.

| Type | Target | Approach |
|---|---|---|
| Unit | `BooksService` | Stub `IBookRepository` and `IFeedCacheInvalidator` — tests business rules in pure isolation |
| Unit | `FeedService` | Stub `IBookRepository` and `ICacheProvider` — tests cache hit/miss, limit clamping, invalidation |
| Unit | `FeedScoringWeights` | Pure constants — asserts weights sum to 1 and page weight = 0.8 |
| Integration | `GET/POST/PATCH/DELETE /api/books` | Full Express stack, real Joi validation, stubbed service |
| Integration | `GET /api/feed` | Full stack including ETag/304 path, pagination, auth guard |

**Why stub the repository in unit tests, but not in integration tests?** Unit tests verify business invariants in isolation — they should never fail because MongoDB is down. Integration tests verify the HTTP contract (status codes, response shapes, auth enforcement) — they stub at the service layer, not the DB layer, so they test the full request pipeline without an external dependency.

---

## 11. Docker and Operations

**Multi-stage Dockerfile:**
1. `deps` — `npm ci --only=production` (production deps only)
2. `build` — full deps + `tsc`
3. `runtime` — `dist/` + prod modules only, runs as non-root `USER node`

**docker-compose.yml:** `app` (horizontally scalable) + `mongo:7` with healthcheck + `nginx` round-robin load balancer. The `nginx` service uses `depends_on: condition: service_healthy` — it will not start until the app passes its `GET /api/health` check. This prevents the `host not found in upstream` errors that occur when Nginx starts before the app is listening.

**Idempotent seed:** All seed operations use `findOneAndUpdate + upsert: true`. Three instances starting simultaneously produce no duplicates and no errors.
