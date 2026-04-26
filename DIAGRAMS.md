# System Diagrams

---

## ERD

```mermaid
erDiagram
    LIBRARY {
        ObjectId _id PK
        string   name
        string   location
    }

    USER {
        ObjectId  _id         PK
        string    username     UK
        string    passwordHash
        string    country
        ObjectId  libraries[]  FK
        enum      role
    }

    BOOK {
        ObjectId _id           PK
        string   title
        string   author
        string   authorCountry
        date     publishedDate
        number   pages
        ObjectId library        FK
    }

    REFRESH_TOKEN {
        ObjectId _id       PK
        ObjectId userId    FK
        string   token     UK
        date     expiresAt
    }

    LIBRARY  ||--o{  BOOK          : "contains"
    LIBRARY  }o--o{  USER          : "members"
    USER     ||--o{  REFRESH_TOKEN : "has"
```

---

## Sequence Diagrams

### 1. Login

```mermaid
sequenceDiagram
    participant C  as Client
    participant A  as API
    participant DB as MongoDB

    C->>A: POST /api/auth/login { username, password }

    alt missing fields
        A-->>C: 400 VALIDATION_ERROR
    end

    A->>DB: User.findOne({ username })

    alt user not found
        DB-->>A: null
        A-->>C: 401 INVALID_CREDENTIALS
    end

    DB-->>A: User document
    A->>A: bcrypt.compare(password, hash)

    alt wrong password
        A-->>C: 401 INVALID_CREDENTIALS
    end

    A->>A: jwt.sign(payload, secret, 15m)
    A->>A: jwt.sign(userId, secret, 7d)
    A->>DB: RefreshToken.create({ userId, token, expiresAt })
    DB-->>A: saved
    A-->>C: 200 { accessToken, refreshToken }
```

---

### 2. Token Refresh + Logout

```mermaid
sequenceDiagram
    participant C  as Client
    participant A  as API
    participant DB as MongoDB

    C->>A: POST /api/auth/refresh { refreshToken }

    alt token missing
        A-->>C: 400 VALIDATION_ERROR
    end

    A->>DB: RefreshToken.findOne({ token, expiresAt > now })

    alt not found or expired
        DB-->>A: null
        A-->>C: 401 INVALID_OR_EXPIRED_REFRESH_TOKEN
    end

    DB-->>A: record
    A->>DB: User.findById(record.userId)
    A->>A: jwt.sign(newPayload, secret, 15m)
    A-->>C: 200 { accessToken }

    Note over C,A: Logout
    C->>A: POST /api/auth/logout { refreshToken }
    A->>DB: RefreshToken.deleteOne({ token })
    DB-->>A: deleted
    A-->>C: 204 No Content
```

---

### 3. JWT Authentication Middleware (all protected routes)

```mermaid
sequenceDiagram
    participant C  as Client
    participant MW as Auth Middleware
    participant H  as Route Handler

    C->>MW: Request + Authorization: Bearer <token>

    alt header missing or malformed
        MW-->>C: 401 MISSING_OR_MALFORMED_AUTH_HEADER
    end

    MW->>MW: jwt.verify(token, secret, { algorithms: [HS256] })

    alt invalid signature
        MW-->>C: 401 INVALID_OR_EXPIRED_TOKEN
    end

    alt token expired
        MW-->>C: 401 INVALID_OR_EXPIRED_TOKEN
    end

    MW->>H: next() with req.user = { sub, username, country, libraries, role }
    H-->>C: response
```

---

### 4. Create Book

```mermaid
sequenceDiagram
    participant C  as Client
    participant MW as Auth Middleware
    participant V  as Validate Middleware
    participant S  as BooksService
    participant DB as MongoDB

    C->>MW: POST /api/books + Bearer token
    MW->>V: next()

    alt validation fails (pages=0, missing title, bad ObjectId)
        V-->>C: 400 VALIDATION_ERROR / INVALID_ID_FORMAT
    end

    V->>S: create(dto, userLibraries)

    alt library not in user.libraries
        S-->>C: 403 LIBRARY_ACCESS_FORBIDDEN
    end

    S->>DB: Book.create(dto)

    alt duplicate title in same library
        DB-->>S: DuplicateKeyError
        S-->>C: 409 BOOK_TITLE_EXISTS
    end

    DB-->>S: saved Book
    S->>S: invalidateAllFeeds() -> delByPrefix("feed:")
    S-->>C: 201 Book document
```

---

### 5. List / Get Book

```mermaid
sequenceDiagram
    participant C  as Client
    participant MW as Auth Middleware
    participant S  as BooksService
    participant DB as MongoDB

    C->>MW: GET /api/books  (or /api/books/:id)

    alt no token
        MW-->>C: 401 INVALID_OR_EXPIRED_TOKEN / MISSING_OR_MALFORMED_AUTH_HEADER
    end

    MW->>S: findAll(userLibraries, page, limit)
    S->>DB: Book.find({ library: { $in: userLibraries } })
    DB-->>S: [books], total
    S-->>C: 200 { books, total, page, limit }

    Note over C,DB: Single book
    C->>MW: GET /api/books/:id
    MW->>S: findById(id, userLibraries)
    S->>DB: Book.findOne({ _id, library: { $in: userLibraries } })

    alt not found or outside user's libraries
        DB-->>S: null
        S-->>C: 404 BOOK_NOT_FOUND
    end

    DB-->>S: Book
    S-->>C: 200 Book document
```

---

### 6. Update / Delete Book

```mermaid
sequenceDiagram
    participant C  as Client
    participant MW as Auth Middleware
    participant V  as Validate Middleware
    participant S  as BooksService
    participant DB as MongoDB

    C->>MW: PATCH /api/books/:id + Bearer token

    alt empty body
        V-->>C: 400 VALIDATION_ERROR
    end

    MW->>S: update(id, userLibraries, dto)
    S->>DB: Book.findOneAndUpdate({ _id, library: { $in: userLibraries } })

    alt book not found or outside libraries
        DB-->>S: null
        S-->>C: 404 BOOK_NOT_FOUND
    end

    alt duplicate title conflict
        DB-->>S: DuplicateKeyError
        S-->>C: 409 BOOK_TITLE_EXISTS
    end

    DB-->>S: updated Book
    S->>S: invalidateAllFeeds() -> delByPrefix("feed:")
    S-->>C: 200 updated Book

    Note over C,DB: Delete
    C->>MW: DELETE /api/books/:id
    MW->>S: delete(id, userLibraries)
    S->>DB: Book.deleteOne({ _id, library: { $in: userLibraries } })

    alt deletedCount === 0
        S-->>C: 404 BOOK_NOT_FOUND
    end

    DB-->>S: deletedCount: 1
    S->>S: invalidateAllFeeds() -> delByPrefix("feed:")
    S-->>C: 204 No Content
```

---

### 7. Feed — with Cache and Recompute

```mermaid
sequenceDiagram
    participant C  as Client
    participant MW as Auth Middleware
    participant FS as FeedService
    participant R  as Redis (ICacheProvider)
    participant DB as MongoDB

    C->>MW: GET /api/feed?page=1&limit=20 + Bearer token

    alt no token
        MW-->>C: 401 INVALID_OR_EXPIRED_TOKEN / MISSING_OR_MALFORMED_AUTH_HEADER
    end

    MW->>FS: getFeed(userId, libraries, country, page, limit)

    alt user has no libraries
        FS-->>C: 200 { books: [] }
    end

    FS->>R: get("feed:{userId}:{page}:{limit}")

    alt cache hit
        R-->>FS: cached JSON string
        FS->>FS: computeEtag(books)
        FS-->>C: check If-None-Match header

        alt ETag matches
            FS-->>C: 304 Not Modified (no body, saves bandwidth)
        end

        FS-->>C: 200 { books, page, limit } + ETag + Cache-Control
    end

    R-->>FS: null (miss)
    FS->>DB: Book.aggregate(simple feed pipeline)<br/>match→age/score→sort→paginate
    DB-->>FS: FeedBookItem[]

    alt DB error / timeout
        DB-->>FS: error
        FS-->>C: 500 INTERNAL_ERROR
    end

    FS->>R: set("feed:{userId}:{page}:{limit}", JSON, ttl=60s)
    FS->>FS: computeEtag(books)
    FS-->>C: 200 { books, page, limit } + ETag + Cache-Control: private, max-age=60
```

---

### 8. Feed Cache Invalidation on Book Write

```mermaid
sequenceDiagram
    participant C  as Client
    participant S  as BooksService
    participant DB as MongoDB
    participant FS as FeedService
    participant R  as CacheProvider

    C->>S: create/update/delete book
    S->>DB: successful write
    DB-->>S: success
    S->>FS: invalidateAllFeeds()
    FS->>R: delByPrefix("feed:")
    R-->>FS: keys removed
    FS-->>S: done
    S-->>C: success response

    Note over C,R: Next GET /feed is a cache miss and recomputes fresh ranking
```

---

### 8. Horizontal Scale — request routing

```mermaid
sequenceDiagram
    participant C  as Client
    participant N  as Nginx (LB)
    participant A1 as App Instance 1
    participant A2 as App Instance 2
    participant R  as Redis (shared)
    participant DB as MongoDB (shared)

    C->>N: GET /api/feed

    N->>A1: round-robin route

    A1->>R: get("feed:{userId}:1:20")
    R-->>A1: null (cold start)

    A1->>DB: simple aggregate
    DB-->>A1: books
    A1->>R: set("feed:{userId}:1:20", books, 60s)
    A1-->>C: 200 books + ETag

    Note over C,A2: Second request — may hit different instance
    C->>N: GET /api/feed (If-None-Match: etag)
    N->>A2: round-robin route

    A2->>R: get("feed:{userId}:1:20")
    R-->>A2: cached (A1 populated it)
    A2->>A2: same books → same ETag
    A2-->>C: 304 Not Modified

    Note over N,DB: Rate limiting — both instances share counters
    C->>N: POST /api/auth/login (11th attempt in window)
    N->>A2: route
    A2->>R: INCR rl:{ip} → 11
    R-->>A2: 11 > limit=10
    A2-->>C: 429 Too Many Requests
```
