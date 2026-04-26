import { strict as assert } from 'assert';
import sinon from 'sinon';
import request from 'supertest';
import { Application } from 'express';
import { Types } from 'mongoose';
import { BooksService, FeedService } from '../../src/services';
import { AuthController, BooksController } from '../../src/api/controllers';
import { AuthService } from '../../src/services';
import { JwtProvider } from '../../src/providers';
import { createApp } from '../../src/api/app';
import { makeBook, libId1, userId } from '../helpers/fixtures';

describe('Books routes (integration)', () => {
  let app: Application;
  let booksService: sinon.SinonStubbedInstance<BooksService>;
  let feedService: sinon.SinonStubbedInstance<FeedService>;
  let authService: sinon.SinonStubbedInstance<AuthService>;
  let jwtProvider: JwtProvider;
  let accessToken: string;

  const userLibraries = [libId1.toString()];

  before(() => {
    jwtProvider = new JwtProvider();
    accessToken = jwtProvider.signAccessToken({
      sub: userId.toString(),
      username: 'testuser',
      country: 'US',
      libraries: userLibraries,
      role: 'user',
    });

    booksService = sinon.createStubInstance(BooksService);
    feedService = sinon.createStubInstance(FeedService);
    authService = sinon.createStubInstance(AuthService);

    const authController = new AuthController(authService as unknown as AuthService);
    const booksController = new BooksController(
      booksService as unknown as BooksService,
      feedService as unknown as FeedService
    );
    app = createApp(authController, booksController, jwtProvider) as any;
  });

  afterEach(() => sinon.reset());

  // --- GET /api/books ---

  describe('GET /api/books', () => {
    it('returns 200 with book list', async () => {
      const book = makeBook();
      booksService.findAll.resolves({ books: [book], total: 1, page: 1, limit: 20 });

      const res = await request(app)
        .get('/api/books')
        .set('Authorization', `Bearer ${accessToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.total, 1);
    });

    it('returns 401 without token', async () => {
      const res = await request(app).get('/api/books');
      assert.equal(res.status, 401);
    });
  });

  // --- POST /api/books ---

  describe('POST /api/books', () => {
    it('returns 201 with created book', async () => {
      const book = makeBook();
      booksService.create.resolves(book);

      const res = await request(app)
        .post('/api/books')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          title: 'New Book',
          author: 'Author',
          authorCountry: 'US',
          publishedDate: '2020-01-01',
          pages: 200,
          library: libId1.toString(),
        });

      assert.equal(res.status, 201);
    });

    it('returns 400 when pages is 0 (negative case)', async () => {
      const res = await request(app)
        .post('/api/books')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          title: 'Bad Book',
          author: 'Author',
          authorCountry: 'US',
          publishedDate: '2020-01-01',
          pages: 0,
          library: libId1.toString(),
        });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });

    it('returns 400 when title is missing (negative case)', async () => {
      const res = await request(app)
        .post('/api/books')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          author: 'Author',
          authorCountry: 'US',
          publishedDate: '2020-01-01',
          pages: 100,
          library: libId1.toString(),
        });

      assert.equal(res.status, 400);
    });

    it('returns 403 when user is not member of the library (negative case)', async () => {
      const { ErrorCodes, ForbiddenError } = await import('../../src/utils');
      booksService.create.rejects(new ForbiddenError(ErrorCodes.LIBRARY_ACCESS_FORBIDDEN));

      const res = await request(app)
        .post('/api/books')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          title: 'Forbidden Book',
          author: 'Author',
          authorCountry: 'US',
          publishedDate: '2020-01-01',
          pages: 100,
          library: new Types.ObjectId().toString(),
        });

      assert.equal(res.status, 403);
    });
  });

  // --- GET /api/books/:id ---

  describe('GET /api/books/:id', () => {
    it('returns 404 for non-existent book (negative case)', async () => {
      const { ErrorCodes, NotFoundError } = await import('../../src/utils');
      booksService.findById.rejects(new NotFoundError(ErrorCodes.BOOK_NOT_FOUND));

      const res = await request(app)
        .get(`/api/books/${new Types.ObjectId()}`)
        .set('Authorization', `Bearer ${accessToken}`);

      assert.equal(res.status, 404);
    });
  });

  // --- PATCH /api/books/:id ---

  describe('PATCH /api/books/:id', () => {
    it('returns 200 with updated book', async () => {
      const book = makeBook({ title: 'Updated' });
      booksService.update.resolves(book);

      const res = await request(app)
        .patch(`/api/books/${book._id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ title: 'Updated' });

      assert.equal(res.status, 200);
      assert.equal(res.body.title, 'Updated');
    });

    it('returns 400 when update body is empty (negative case)', async () => {
      const res = await request(app)
        .patch(`/api/books/${new Types.ObjectId()}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({});

      assert.equal(res.status, 400);
    });
  });

  // --- DELETE /api/books/:id ---

  describe('DELETE /api/books/:id', () => {
    it('returns 204 on successful delete', async () => {
      booksService.delete.resolves();

      const res = await request(app)
        .delete(`/api/books/${new Types.ObjectId()}`)
        .set('Authorization', `Bearer ${accessToken}`);

      assert.equal(res.status, 204);
    });
  });
});
