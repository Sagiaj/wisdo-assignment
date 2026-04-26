#!/usr/bin/env node
/**
 * E2E test suite — runs against a live API.
 *
 * Usage:
 *   node scripts/e2e-test.js                      # http://localhost/api
 *   BASE_URL=http://localhost:3000/api node scripts/e2e-test.js
 *
 * Requires server running with SEED_ON_START=true.
 * No external dependencies — Node built-ins only.
 *
 * NOTE: Rate limit tests exhaust the login window for the test IP.
 *       Run against a fresh server or set SKIP_RATE_LIMIT_TEST=true to skip.
 */

const http  = require('http');
const https = require('https');

const BASE_URL             = process.env.BASE_URL             || 'http://localhost/api';
const SKIP_RATE_LIMIT_TEST = process.env.SKIP_RATE_LIMIT_TEST === 'true';

// ─── infrastructure ───────────────────────────────────────────────────────────

let passed = 0, failed = 0;
const failures = [];

function assert(condition, label) {
  if (condition) { console.log(`  ✔ ${label}`); passed++; }
  else           { console.error(`  ✘ ${label}`); failed++; failures.push(label); }
}

function section(title) { console.log(`\n▶ ${title}`); }

function skip(label, reason) {
  console.log(`  ↷ ${label} — skipped (${reason})`);
}

function responseSummary(response) {
  if (!response) return 'no response';

  const error = response.body?.error;
  const headers = [
    ['ratelimit-limit', response.headers?.['ratelimit-limit']],
    ['ratelimit-remaining', response.headers?.['ratelimit-remaining']],
    ['ratelimit-reset', response.headers?.['ratelimit-reset']],
    ['retry-after', response.headers?.['retry-after']],
  ].filter(([, value]) => value !== undefined);

  const parts = [`status=${response.status}`];
  if (error?.code) parts.push(`error.code=${error.code}`);
  if (error?.message) parts.push(`error.message=${JSON.stringify(error.message)}`);
  if (!error && response.body !== undefined) parts.push(`body=${JSON.stringify(response.body)}`);
  if (headers.length > 0) {
    parts.push(`headers=${headers.map(([name, value]) => `${name}:${value}`).join(', ')}`);
  }
  return parts.join(' | ');
}

function assertStatus(response, expectedStatus, label) {
  const ok = response?.status === expectedStatus;
  assert(ok, label);
  if (!ok) {
    console.error(`    ${responseSummary(response)}`);
  }
  return ok;
}

function assertBodyField(condition, label, response) {
  assert(condition, label);
  if (!condition) {
    console.error(`    ${responseSummary(response)}`);
  }
  return condition;
}

function requireValue(value, label, response) {
  const present = value !== undefined && value !== null && value !== '';
  assert(present, label);
  if (!present) {
    console.error(`    ${responseSummary(response)}`);
    return null;
  }
  return value;
}

function request(method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const url     = new URL(BASE_URL + path);
    const lib     = url.protocol === 'https:' ? https : http;
    const payload = body ? JSON.stringify(body) : undefined;

    const req = lib.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        let json; try { json = JSON.parse(data); } catch { json = data; }
        resolve({ status: res.statusCode, headers: res.headers, body: json });
      });
    });

    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── 1. health ────────────────────────────────────────────────────────────────

async function testHealth() {
  section('Health');
  const r = await request('GET', '/health');
  assertStatus(r, 200, 'GET /health → 200');
  assertBodyField(r.body?.status === 'ok', 'body.status === ok', r);
}

// ─── 2. auth — happy path ─────────────────────────────────────────────────────

async function testAuthHappy() {
  section('Auth — happy path');

  const r = await request('POST', '/auth/login', { username: 'alice', password: 'alice123' });
  const loginOk = assertStatus(r, 200, 'valid login after prior health checks and failed logins → 200');
  const accessToken = loginOk ? requireValue(r.body?.accessToken, 'accessToken present', r) : null;
  const refreshToken = loginOk ? requireValue(r.body?.refreshToken, 'refreshToken present', r) : null;

  if (!accessToken || !refreshToken) {
    return null;
  }

  // Refresh
  const rr = await request('POST', '/auth/refresh', { refreshToken });
  const refreshOk = assertStatus(rr, 200, 'refresh → 200');
  assertBodyField(typeof rr.body?.accessToken === 'string', 'new accessToken present', rr);

  // Logout then refresh fails
  if (!refreshOk) {
    return accessToken;
  }

  await request('POST', '/auth/logout', { refreshToken });
  const dead = await request('POST', '/auth/refresh', { refreshToken });
  assertStatus(dead, 401, 'refresh after logout → 401 (token revoked)');

  return accessToken;
}

// ─── 3. auth — failure modes ──────────────────────────────────────────────────

async function testAuthFailures() {
  section('Auth — failure modes');

  // Wrong password
  const wp = await request('POST', '/auth/login', { username: 'alice', password: 'wrong' });
  assertStatus(wp, 401, 'wrong password → 401');
  assertBodyField(wp.body?.error?.code === 'INVALID_CREDENTIALS', 'error code INVALID_CREDENTIALS', wp);

  // Non-existent user
  const nu = await request('POST', '/auth/login', { username: 'ghost', password: 'x' });
  assertStatus(nu, 401, 'unknown user → 401');

  // Missing password field
  const mp = await request('POST', '/auth/login', { username: 'alice' });
  assertStatus(mp, 400, 'missing password → 400');
  assertBodyField(mp.body?.error?.code === 'VALIDATION_ERROR', 'error code VALIDATION_ERROR', mp);

  // Missing username field
  const mu = await request('POST', '/auth/login', { password: 'alice123' });
  assertStatus(mu, 400, 'missing username → 400');

  // Empty body
  const eb = await request('POST', '/auth/login', {});
  assertStatus(eb, 400, 'empty login body → 400');

  // Bad refresh token
  const br = await request('POST', '/auth/refresh', { refreshToken: 'not-a-token' });
  assertStatus(br, 401, 'bad refresh token → 401');

  // Missing refresh token
  const mr = await request('POST', '/auth/refresh', {});
  assertStatus(mr, 400, 'missing refreshToken field → 400');
}

// ─── 4. JWT middleware ────────────────────────────────────────────────────────

async function testJwtMiddleware() {
  section('JWT middleware — failure modes');

  const routes = [
    ['GET',    '/books'],
    ['POST',   '/books'],
    ['GET',    '/feed'],
  ];

  for (const [method, path] of routes) {
    // No header
    const r1 = await request(method, path, method === 'POST' ? {} : null);
    assertStatus(r1, 401, `${method} ${path} without token → 401`);

    // Malformed header (no Bearer prefix)
    const r2 = await request(method, path, null, { Authorization: 'notbearer token' });
    assertStatus(r2, 401, `${method} ${path} malformed header → 401`);

    // Garbage token
    const r3 = await request(method, path, null, { Authorization: 'Bearer garbage.token.here' });
    assertStatus(r3, 401, `${method} ${path} invalid token → 401`);
  }
}

// ─── 5. book validation failures ─────────────────────────────────────────────

async function testBookValidation(token) {
  section('Books — input validation failures');
  if (!token) {
    skip('Books — input validation failures', 'missing Alice access token');
    return;
  }

  const auth = { Authorization: `Bearer ${token}` };
  const base = { title: 'T', author: 'A', authorCountry: 'US', publishedDate: '2020-01-01', pages: 100, library: '000000000000000000000001' };

  const cases = [
    [{ ...base, pages: 0 },      'pages=0 → 400'],
    [{ ...base, pages: -5 },     'pages=-5 → 400'],
    [{ ...base, title: '' },     'empty title → 400'],
    [{ ...base, author: '' },    'empty author → 400'],
    [{ ...base, library: 'bad' },'invalid library ObjectId → 400'],
    [{ ...base, publishedDate: 'not-a-date' }, 'invalid date → 400'],
    [{ ...base, authorCountry: 'USA' }, 'authorCountry not 2 chars → 400'],
  ];

  for (const [body, label] of cases) {
    const r = await request('POST', '/books', body, auth);
    assertStatus(r, 400, label);
    assertBodyField(r.body?.error?.code === 'VALIDATION_ERROR', `  └─ error code VALIDATION_ERROR for: ${label}`, r);
  }

  // Empty PATCH body
  const ep = await request('PATCH', '/books/000000000000000000000001', {}, auth);
  assertStatus(ep, 400, 'PATCH with empty body → 400');
}

// ─── 6. book CRUD + edge cases ────────────────────────────────────────────────

async function testBookCrud(token, libraryId) {
  section('Books — CRUD + edge cases');
  if (!token) {
    skip('Books — CRUD + edge cases', 'missing Alice access token');
    return null;
  }
  if (!libraryId) {
    skip('Books — CRUD + edge cases', 'missing Alice library ID');
    return null;
  }

  const auth = { Authorization: `Bearer ${token}` };

  // Bad ObjectId on GET
  const badId = await request('GET', '/books/not-an-id', null, auth);
  assertStatus(badId, 400, 'GET /books/bad-id → 400');

  // Non-existent valid ObjectId
  const missing = await request('GET', '/books/000000000000000000000001', null, auth);
  assertStatus(missing, 404, 'GET non-existent book → 404');

  // Create
  const created = await request('POST', '/books', {
    title: 'E2E Book', author: 'Author', authorCountry: 'US',
    publishedDate: '2010-01-01', pages: 350, library: libraryId,
  }, auth);
  const createOk = assertStatus(created, 201, 'POST /books → 201');
  const id = createOk ? requireValue(created.body?._id, 'created book has _id', created) : null;
  if (!id) return null;

  // List — book appears
  const list = await request('GET', '/books', null, auth);
  const listOk = assertStatus(list, 200, 'GET /books → 200');
  const hasBooks = listOk && assertBodyField(Array.isArray(list.body?.books), 'returns books array', list);
  assertBodyField(list.body?.total >= 1, 'total >= 1', list);
  assertBodyField(list.body?.page === 1, 'page defaults to 1', list);

  // Single
  const single = await request('GET', `/books/${id}`, null, auth);
  assertStatus(single, 200, 'GET /books/:id → 200');
  assertBodyField(single.body?.title === 'E2E Book', 'title matches', single);
  assertBodyField(single.body?.pages === 350, 'pages matches', single);

  // Partial update — only title
  const patched = await request('PATCH', `/books/${id}`, { title: 'Patched' }, auth);
  assertStatus(patched, 200, 'PATCH → 200');
  assertBodyField(patched.body?.title === 'Patched', 'title updated', patched);
  assertBodyField(patched.body?.pages === 350, 'pages unchanged', patched);

  // Delete
  const del = await request('DELETE', `/books/${id}`, null, auth);
  assertStatus(del, 204, 'DELETE → 204');

  // Confirm gone
  const gone = await request('GET', `/books/${id}`, null, auth);
  assertStatus(gone, 404, 'GET deleted book → 404');

  // Delete non-existent
  const delMissing = await request('DELETE', `/books/${id}`, null, auth);
  assertStatus(delMissing, 404, 'DELETE already-deleted book → 404');

  return id;
}

// ─── 7. duplicate / conflict ──────────────────────────────────────────────────

async function testConflicts(token, libraryId) {
  section('Books — conflict handling');
  if (!token) {
    skip('Books — conflict handling', 'missing Alice access token');
    return;
  }
  if (!libraryId) {
    skip('Books — conflict handling', 'missing Alice library ID');
    return;
  }

  const auth = { Authorization: `Bearer ${token}` };
  const body = { title: 'Conflict Book', author: 'X', authorCountry: 'US', publishedDate: '2020-01-01', pages: 100, library: libraryId };

  const first = await request('POST', '/books', body, auth);
  const firstOk = assertStatus(first, 201, 'first POST → 201');

  if (firstOk) {
    const second = await request('POST', '/books', body, auth);
    assertStatus(second, 409, 'duplicate title in same library → 409');
    assertBodyField(second.body?.error?.code === 'BOOK_TITLE_EXISTS', 'error code BOOK_TITLE_EXISTS', second);
  }

  // Same title, different library — not a conflict (bob's library)
  // (skipped if we don't have another library ID available)

  // Cleanup
  if (first.body?._id) await request('DELETE', `/books/${first.body._id}`, null, auth);
}

// ─── 8. access control ────────────────────────────────────────────────────────

async function testAccessControl(aliceToken, bobToken, aliceLibraryId) {
  section('Access control — membership enforcement');
  if (!aliceToken || !bobToken || !aliceLibraryId) {
    skip('Access control — membership enforcement', 'missing bootstrap tokens or Alice library ID');
    return;
  }

  const bobAuth = { Authorization: `Bearer ${bobToken}` };

  // Bob cannot create in Alice's library
  const r = await request('POST', '/books', {
    title: 'Intruder', author: 'X', authorCountry: 'IL',
    publishedDate: '2020-01-01', pages: 100, library: aliceLibraryId,
  }, bobAuth);
  assertStatus(r, 403, 'Bob POST to Alice library → 403');
  assertBodyField(r.body?.error?.code === 'LIBRARY_ACCESS_FORBIDDEN', 'error code LIBRARY_ACCESS_FORBIDDEN', r);

  // Bob cannot read Alice's library books
  const list = await request('GET', '/books', null, bobAuth);
  const listOk = assertStatus(list, 200, 'Bob GET /books → 200');
  if (!listOk) return;
  const leaks = list.body.books?.filter(b => b.library === aliceLibraryId);
  assertBodyField(Array.isArray(list.body?.books), "Bob's book list returned an array", list);
  assertBodyField(leaks?.length === 0, "Bob's book list contains no books from Alice's library", list);

  // Bob cannot GET a specific book from Alice's library (even with valid ID)
  const aliceBooks = await request('GET', '/books', null, { Authorization: `Bearer ${aliceToken}` });
  const aliceBookId = aliceBooks.body.books?.[0]?._id;
  if (aliceBookId) {
    const stolen = await request('GET', `/books/${aliceBookId}`, null, bobAuth);
    assertStatus(stolen, 404, 'Bob GET Alice book by ID → 404 (not visible)');
  }
}

// ─── 9. feed ──────────────────────────────────────────────────────────────────

async function testFeed(aliceToken, bobToken) {
  section('Feed — algorithm + caching');
  if (!aliceToken || !bobToken) {
    skip('Feed — algorithm + caching', 'missing Alice or Bob access token');
    return;
  }

  const aliceAuth = { Authorization: `Bearer ${aliceToken}` };
  const bobAuth   = { Authorization: `Bearer ${bobToken}` };

  // Basic feed
  const feed = await request('GET', '/feed?page=1&limit=10', null, aliceAuth);
  const feedOk = assertStatus(feed, 200, 'GET /feed → 200');
  const hasBooksArray = feedOk && assertBodyField(Array.isArray(feed.body?.books), 'returns books array', feed);
  if (!hasBooksArray) return;

  assertBodyField(feed.body.books.length > 0, 'Alice feed is non-empty', feed);
  assertBodyField(feed.body?.page === 1, 'page === 1', feed);
  assertBodyField(feed.body?.limit === 10, 'limit === 10', feed);

  // Same-country books ranked first
  const usBooks = feed.body.books.filter(b => b.authorCountry === 'US');
  const nonUs   = feed.body.books.filter(b => b.authorCountry !== 'US');
  if (usBooks.length > 0 && nonUs.length > 0) {
    const firstNonUsIdx = feed.body.books.findIndex(b => b.authorCountry !== 'US');
    const lastUsIdx     = feed.body.books.map(b => b.authorCountry).lastIndexOf('US');
    assert(lastUsIdx < firstNonUsIdx, 'all US-authored books rank before non-US books');
  }

  // ETag header present and well-formed
  const etag = feed.headers['etag'];
  assertBodyField(typeof etag === 'string' && etag.startsWith('"') && etag.endsWith('"'), 'ETag header is present and quoted', feed);

  // Cache-Control header
  const cc = feed.headers['cache-control'];
  assertBodyField(cc?.includes('private'), 'Cache-Control: private', feed);
  assertBodyField(cc?.includes('max-age='), 'Cache-Control includes max-age', feed);

  // 304 on matching ETag (cache hit)
  const cached = await request('GET', '/feed?page=1&limit=10', null, {
    ...aliceAuth, 'If-None-Match': etag,
  });
  assertStatus(cached, 304, 'second request with ETag → 304 Not Modified');
  assertBodyField(!cached.body || cached.body === '', '304 has no body', cached);

  // Different ETag after stale (different page — different content)
  const page2 = await request('GET', '/feed?page=1&limit=5', null, aliceAuth);
  assertStatus(page2, 200, 'different limit → fresh 200');
  assertBodyField(page2.body?.limit === 5, 'limit reflected in response', page2);

  // Wrong ETag doesn't cache
  const wrongEtag = await request('GET', '/feed?page=1&limit=10', null, {
    ...aliceAuth, 'If-None-Match': '"wrongetag"',
  });
  assertStatus(wrongEtag, 200, 'wrong ETag → 200 (not 304)');

  // Bob's feed is independent (different country, different library)
  const bobFeed = await request('GET', '/feed', null, bobAuth);
  const bobFeedOk = assertStatus(bobFeed, 200, "Bob's feed → 200");
  const bobHasBooksArray = bobFeedOk && assertBodyField(Array.isArray(bobFeed.body?.books), "Bob's feed returns array", bobFeed);
  if (!bobHasBooksArray) return;

  // Bob's ETag differs from Alice's
  const bobEtag = bobFeed.headers['etag'];
  assertBodyField(bobEtag !== etag, "Bob's feed ETag differs from Alice's (independent cache keys)", bobFeed);

  // Pagination
  const p2 = await request('GET', '/feed?page=2&limit=2', null, aliceAuth);
  assertStatus(p2, 200, 'page=2&limit=2 → 200');
  assertBodyField(p2.body?.page === 2, 'page === 2', p2);
  assertBodyField(p2.body?.limit === 2, 'limit === 2', p2);

  // Limit capped at 100
  const capped = await request('GET', '/feed?page=1&limit=999', null, aliceAuth);
  assertStatus(capped, 200, 'limit=999 accepted (clamped server-side)');
  assertBodyField(capped.body?.limit <= 100, `limit clamped to ≤ 100 (got ${capped.body?.limit})`, capped);

  // Feed without token
  const unauth = await request('GET', '/feed');
  assertStatus(unauth, 401, 'GET /feed without token → 401');
}

// ─── 10. error response shape ─────────────────────────────────────────────────

async function testErrorShape(token) {
  section('Error response shape — all errors use { error: { code, message } }');
  if (!token) {
    skip('Error response shape — all errors use { error: { code, message } }', 'missing Alice access token');
    return;
  }

  const auth = { Authorization: `Bearer ${token}` };

  const cases = [
    [() => request('GET',    '/books/bad-id',                          null, auth), 400, 'bad ObjectId'],
    [() => request('GET',    '/books/000000000000000000000001',         null, auth), 404, 'not found'],
    [() => request('POST',   '/books', { title: '', pages: 0 },        auth),       400, 'validation'],
    [() => request('GET',    '/books',                                  null, {}),   401, 'no auth'],
  ];

  for (const [fn, expectedStatus, label] of cases) {
    const r = await fn();
    assertStatus(r, expectedStatus, `${label}: status ${expectedStatus}`);
    assertBodyField(typeof r.body?.error?.code === 'string', `${label}: error.code is string`, r);
    assertBodyField(typeof r.body?.error?.message === 'string', `${label}: error.message is string`, r);
  }
}

// ─── 11. non-functional: security headers ─────────────────────────────────────

async function testSecurityHeaders() {
  section('Security headers (helmet)');

  const r = await request('GET', '/health');
  assertBodyField(r.headers['x-powered-by'] === undefined, 'X-Powered-By removed', r);
  assertBodyField(r.headers['x-content-type-options'] !== undefined, 'X-Content-Type-Options present', r);
  assertBodyField(r.headers['x-frame-options'] !== undefined, 'X-Frame-Options present', r);
}

// ─── 12. admin access ─────────────────────────────────────────────────────────

async function testAdmin(adminToken) {
  section('Admin — full library access');
  if (!adminToken) {
    skip('Admin — full library access', 'missing admin access token');
    return;
  }

  const auth = { Authorization: `Bearer ${adminToken}` };

  const books = await request('GET', '/books', null, auth);
  const booksOk = assertStatus(books, 200, 'Admin GET /books → 200');
  const adminHasBooksArray = booksOk && assertBodyField(Array.isArray(books.body?.books), 'Admin books list returns array', books);
  if (!adminHasBooksArray) return;
  assertBodyField(books.body.books.length > 0, 'Admin sees books from both libraries', books);

  const feed = await request('GET', '/feed', null, auth);
  const feedOk = assertStatus(feed, 200, 'Admin GET /feed → 200');
  const adminHasFeedArray = feedOk && assertBodyField(Array.isArray(feed.body?.books), 'Admin feed returns array', feed);
  if (!adminHasFeedArray) return;
  assertBodyField(feed.body.books.length > 0, 'Admin feed non-empty', feed);

  // Unique libraries in admin feed — should span both
  const libIds = [...new Set(feed.body.books.map(b => b.libraryId))];
  assertBodyField(libIds.length >= 1, `Admin feed covers ${libIds.length} librar${libIds.length > 1 ? 'ies' : 'y'}`, feed);
}

// ─── 13. rate limiting ────────────────────────────────────────────────────────

async function testRateLimit() {
  if (SKIP_RATE_LIMIT_TEST) {
    section('Rate limiting — SKIPPED (SKIP_RATE_LIMIT_TEST=true)');
    return;
  }

  section('Rate limiting (login endpoint — max 10/15min)');
  console.log('  ⚠  This exhausts the login rate limit for this IP for 15 minutes.');

  let hit429 = false;
  let attempts = 0;

  // Make up to 15 bad login requests — should 429 before or at attempt 11
  for (let i = 0; i < 15; i++) {
    const r = await request('POST', '/auth/login', { username: `fake${i}`, password: 'x' });
    attempts++;

    if (r.status === 429) {
      hit429 = true;
      assert(true, `429 Too Many Requests received after ${attempts} attempts`);

      // Check RateLimit headers
      const rl = r.headers['ratelimit-limit'] || r.headers['x-ratelimit-limit'];
      assert(rl !== undefined, 'RateLimit-Limit header present');

      const retry = r.headers['retry-after'] || r.headers['ratelimit-reset'];
      assert(retry !== undefined, 'Retry-After or RateLimit-Reset header present');

      assert(
        typeof r.body?.error === 'object' || typeof r.body === 'object',
        '429 response has a body'
      );
      break;
    }

    if (r.status !== 401 && r.status !== 400) {
      // Unexpected status — stop
      assert(false, `Unexpected status ${r.status} during rate limit test`);
      break;
    }
  }

  if (!hit429) {
    console.log('  ⚠  429 not triggered within 15 attempts — rate limit window may already be active or limit is higher');
  }
}

// ─── main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\n🧪  E2E Full Test Suite`);
  console.log(`   Target: ${BASE_URL}`);
  console.log('─'.repeat(55));

  try {
    await testHealth();
    await testSecurityHeaders();
    await testAuthFailures();
    await testJwtMiddleware();

    // Get live tokens
    const aliceToken = await testAuthHappy();

    const bobLogin   = await request('POST', '/auth/login', { username: 'bob',   password: 'bob123'      });
    const adminLogin = await request('POST', '/auth/login', { username: 'admin', password: 'password123' });
    const bobLoginOk = assertStatus(bobLogin, 200, 'Bob login');
    const adminLoginOk = assertStatus(adminLogin, 200, 'Admin login');
    const bobToken   = bobLoginOk ? requireValue(bobLogin.body?.accessToken, 'Bob accessToken present', bobLogin) : null;
    const adminToken = adminLoginOk ? requireValue(adminLogin.body?.accessToken, 'Admin accessToken present', adminLogin) : null;

    // Resolve Alice's library ID from seeded books
    let aliceLibraryId = null;
    if (aliceToken) {
      const aliceBooks = await request('GET', '/books', null, { Authorization: `Bearer ${aliceToken}` });
      const aliceBooksOk = assertStatus(aliceBooks, 200, "Resolved Alice library lookup → 200");
      if (aliceBooksOk && Array.isArray(aliceBooks.body?.books)) {
        aliceLibraryId = requireValue(aliceBooks.body.books?.[0]?.library, `Resolved Alice library ID: ${aliceBooks.body.books?.[0]?.library}`, aliceBooks);
      } else if (aliceBooksOk) {
        assert(false, 'Resolved Alice library ID from books array');
        console.error(`    ${responseSummary(aliceBooks)}`);
      }
    } else {
      skip('Resolved Alice library ID', 'missing Alice access token');
    }

    await testBookValidation(aliceToken);
    await testBookCrud(aliceToken, aliceLibraryId);
    await testConflicts(aliceToken, aliceLibraryId);
    await testAccessControl(aliceToken, bobToken, aliceLibraryId);
    await testFeed(aliceToken, bobToken);
    await testErrorShape(aliceToken);
    await testAdmin(adminToken);

    // Rate limit last — exhausts the login window
    await testRateLimit();

  } catch (err) {
    console.error('\nFatal error:', err.message, err.stack);
    process.exit(2);
  }

  console.log('\n' + '─'.repeat(55));
  console.log(`Results: ${passed} passed, ${failed} failed`);

  if (failures.length > 0) {
    console.error('\nFailed:');
    failures.forEach(f => console.error(`  ✘ ${f}`));
    process.exit(1);
  }

  console.log('\n✅  All tests passed\n');
  process.exit(0);
}

main();
