# Book Management API

A production-grade RESTful API for managing books across libraries, with JWT authentication and an algorithmic feed. Built for horizontal scalability.

---

## Stack

| Technology | Purpose |
|---|---|
| Node.js + Express | Web framework |
| TypeScript | Language |
| MongoDB + Mongoose | Database & ODM |
| JWT (HS256) | Authentication |
| Docker + nginx | Containerization & load balancing |
| Mocha + Sinon | Testing |

---

## Quick Start

### With Docker (recommended)

```bash
cp .env.example .env
# Edit JWT_SECRET in .env

docker-compose up --build
```

API available at `http://localhost/api`.

### Horizontal scaling (3 instances behind nginx)

```bash
docker-compose up --build --scale app=3
```

All instances are stateless — seeding is idempotent, so concurrent starts are safe.

### Local development

```bash
cp .env.example .env
# Set MONGO_URI=mongodb://localhost:27017/bookdb in .env
npm install
npm run dev
```

### Minimal run flow

```bash
cp .env.example .env
# set JWT_SECRET and MONGO_URI
npm install
npm test
docker-compose up --build
```

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | App port |
| `MONGO_URI` | `mongodb://localhost:27017/bookdb` | MongoDB connection string |
| `MONGO_POOL_SIZE` | `10` | Connections per instance |
| `JWT_SECRET` | *(required in prod)* | HS256 signing secret |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Access token TTL |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | Refresh token TTL |
| `SEED_ON_START` | `false` | Preload sample data on startup |
| `RATE_LIMIT_MAX` | `100` | Requests per 15 min (global) |
| `RATE_LIMIT_LOGIN_MAX` | `10` | Requests per 15 min (login) |
| `FEED_CACHE_TTL_SECONDS` | `60` | Feed HTTP cache max-age |

---

## Seeded Credentials

When `SEED_ON_START=true`:

| Username | Password | Country | Libraries |
|---|---|---|---|
| `admin` | `password123` | US | NY + TLV |
| `alice` | `alice123` | US | NY |
| `bob` | `bob123` | IL | TLV |

---

## API Reference

### Authentication

#### `POST /api/auth/login`
```json
{ "username": "alice", "password": "alice123" }
```
Returns `{ accessToken, refreshToken }`.

#### `POST /api/auth/refresh`
```json
{ "refreshToken": "<token>" }
```
Returns `{ accessToken }`.

#### `POST /api/auth/logout`
```json
{ "refreshToken": "<token>" }
```
Returns `204`.

---

### Books (all require `Authorization: Bearer <accessToken>`)

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/books` | Create a book |
| `GET` | `/api/books?page=1&limit=20` | List books (paginated) |
| `GET` | `/api/books/:id` | Get a single book |
| `PATCH` | `/api/books/:id` | Update a book |
| `DELETE` | `/api/books/:id` | Delete a book |

**Create/Update body:**
```json
{
  "title": "Infinite Jest",
  "author": "David Foster Wallace",
  "authorCountry": "US",
  "publishedDate": "1996-02-01",
  "pages": 1079,
  "library": "<libraryId>"
}
```

> Users can only create or view books in libraries they are members of (403 otherwise).

---

### Feed

#### `GET /api/feed?page=1&limit=20`

Returns a ranked list of recommended books for the authenticated user.

**Ranking rules:**
1. Books from the user's member libraries only.
2. Books by authors from the **same country as the user** appear first.
3. Within each group, ranked by weighted score: **80% pages (longer = higher)** + **20% age (older = higher)**.
4. Paginated — max 100 per page.

**Caching:** Responses include `ETag` and `Cache-Control: private, max-age=60`. Send `If-None-Match` to receive `304 Not Modified` and skip re-fetching.

**Invalidation:** Successful book create/update/delete clears feed cache globally. The next `GET /api/feed` recomputes fresh results; users do not need to re-login for book changes.

---

## Design Assumptions

1. **`authorCountry` field on Book** — The spec defines `author` as a free-text string but the feed algorithm requires country comparison. A dedicated `authorCountry: string` field is added to enable indexed lookups at scale. The alternative (parsing country from author name at query time) is unreliable and un-indexable.

2. **Feed scoring runs entirely inside MongoDB** — a two-pass aggregation: pass 1 computes `min/max` bounds across the user's visible books; pass 2 uses those bounds to normalise each book's score relative to the collection, then sorts and paginates. Node.js receives only the requested page. No data materialised in application memory.

3. **Short-lived access tokens (15min)** — JWT is stateless, which is essential for horizontal scaling (no shared session store). The tradeoff is that membership/role/country changes are not visible until token refresh or re-login. A compromised token also remains valid for up to 15 minutes post-logout. Production mitigation: Redis-backed `jti` blacklist.

4. **Feed cache invalidation is global on book writes** — rather than compute which member users are affected by a library change, assignment scope favors correctness and simplicity. Any successful book create/update/delete clears `feed:*`; the next feed request recomputes and repopulates cache.

5. **Separate rate-limit namespaces** — global and login rate limits use separate Redis key prefixes so login requests don’t consume the same logical counter twice in scaled deployments.

6. **Idempotent seeding** — All seed operations use `findOneAndUpdate` with `upsert: true`. Safe to run from N concurrent instances on startup.

---

## Architecture

```
src/
  api/          HTTP layer — controllers, middleware, routes
  config/       Typed env config
  contracts/    Interfaces only (IBookRepository, IUserRepository, IJwtProvider)
  models/       Mongoose schemas + indexes
  policies/     Feed ranking constants (weights used by the MongoDB aggregation)
  providers/    Vendor adapters — MongoProvider, JwtProvider, repositories
  services/     Business logic — AuthService, BooksService, FeedService
  scripts/      seed.ts (idempotent upserts)
  utils/        AppError hierarchy, SystemClock
  index.ts      Composition root — wires all dependencies
```

Key design principle: **services depend on contracts (interfaces), never on concrete implementations**. The composition root (`index.ts`) is the only place that wires implementations to abstractions.

### MongoDB Indexes

| Collection | Index | Purpose |
|---|---|---|
| books | `{ library: 1 }` | Primary filter for all queries |
| books | `{ library: 1, authorCountry: 1, pages: -1 }` | Feed scan locality |
| books | `{ library: 1, title: 1 }` unique | Integrity + title lookups |
| users | `{ username: 1 }` unique | Login lookup |

### Horizontal Scale

| Concern | This implementation | Production path |
|---|---|---|
| Auth state | Stateless JWT (15min) | Redis `jti` blacklist for revocation |
| DB connections | Mongoose pool, `MONGO_POOL_SIZE` env | `mongos` proxy / Atlas pooling |
| Feed cache | Per-user feed cache + ETag, invalidated on any book write | Selective per-library invalidation if scope grows |
| Rate limiting | Separate global/login counters; Redis-backed when configured | Already production-ready with Redis |
| Write coherence | Single mongod (docker-compose) | Replica set, `writeConcern: majority` |
| Seed | Idempotent upserts | Versioned `migrate-mongo` migrations |

---

## Running Tests

```bash
npm test
```

32 tests covering:
- Unit: `BooksService` (membership guard, CRUD, duplicate-key mapping, cache invalidation)
- Unit: `FeedScoringWeights` (spec-defined weight constants)
- Unit: `FeedService` (empty libraries, limit clamping, cache hit/miss, invalidation)
- Integration: `GET/POST/PATCH/DELETE /api/books` (happy + negative cases)
- Integration: `GET /api/feed` (ranking, empty, ETag 304, pagination, auth)

---

## Submission Zip

To create a clean submission zip that keeps `README.md` but excludes the extra architecture/decision markdown files:

```bash
bash scripts/create-submission-zip.sh
```

This creates `wisdo-assignment.zip` in the project root and includes only:
- `README.md`
- `.env.example`
- runtime/build files (`package*.json`, `tsconfig.json`, `Dockerfile`, `docker-compose.yml`, `nginx.conf`)
- source, tests, and scripts

