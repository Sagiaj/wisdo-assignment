import { strict as assert } from 'assert';
import sinon from 'sinon';
import request from 'supertest';
import { Application } from 'express';
import { BooksService, FeedService, AuthService } from '../../src/services';
import { AuthController, BooksController } from '../../src/api/controllers';
import { JwtProvider } from '../../src/providers';
import { createApp } from '../../src/api/app';
import { makeFeedBook, libId1, userId } from '../helpers/fixtures';

describe('Feed route (integration)', () => {
  let app: Application;
  let feedService: sinon.SinonStubbedInstance<FeedService>;
  let booksService: sinon.SinonStubbedInstance<BooksService>;
  let accessToken: string;
  let jwtProvider: JwtProvider;

  before(() => {
    jwtProvider = new JwtProvider();
    accessToken = jwtProvider.signAccessToken({
      sub: userId.toString(),
      username: 'testuser',
      country: 'US',
      libraries: [libId1.toString()],
      role: 'user',
    });

    booksService = sinon.createStubInstance(BooksService);
    feedService = sinon.createStubInstance(FeedService);
    const authService = sinon.createStubInstance(AuthService);

    const authController = new AuthController(authService as unknown as AuthService);
    const booksController = new BooksController(
      booksService as unknown as BooksService,
      feedService as unknown as FeedService
    );
    app = createApp(authController, booksController, jwtProvider) as any;
  });

  afterEach(() => sinon.reset());

  it('returns 200 with ranked books', async () => {
    const books = [
      makeFeedBook({ authorCountry: 'US', pages: 500 }),
      makeFeedBook({ authorCountry: 'BR', pages: 200 }),
    ];
    feedService.getFeed.resolves({ books, etag: '"abc123"' });

    const res = await request(app)
      .get('/api/feed')
      .set('Authorization', `Bearer ${accessToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.books.length, 2);
    // Same-country book should appear first
    assert.equal(res.body.books[0].authorCountry, 'US');
  });

  it('returns 200 with empty array when no books found', async () => {
    feedService.getFeed.resolves({ books: [], etag: '"empty"' });

    const res = await request(app)
      .get('/api/feed')
      .set('Authorization', `Bearer ${accessToken}`);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.books, []);
  });

  it('returns 304 on cache hit (ETag match)', async () => {
    feedService.getFeed.resolves({ books: [], etag: '"abc123"' });

    const res = await request(app)
      .get('/api/feed')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('If-None-Match', '"abc123"');

    assert.equal(res.status, 304);
  });

  it('returns 401 without token (negative case)', async () => {
    const res = await request(app).get('/api/feed');
    assert.equal(res.status, 401);
  });

  it('supports pagination query params', async () => {
    feedService.getFeed.resolves({ books: [], etag: '"x"' });

    const res = await request(app)
      .get('/api/feed?page=2&limit=5')
      .set('Authorization', `Bearer ${accessToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.page, 2);
    assert.equal(res.body.limit, 5);
    sinon.assert.calledOnceWithMatch(feedService.getFeed, sinon.match.any, sinon.match.any, sinon.match.any, 2, 5);
  });
});
