import { strict as assert } from 'assert';
import sinon from 'sinon';
import { Types } from 'mongoose';
import { BooksService } from '../../../src/services';
import { IBookRepository, IFeedCacheInvalidator } from '../../../src/contracts';
import { ConflictError, DuplicateKeyError, ErrorCodes, ForbiddenError, NotFoundError } from '../../../src/utils';
import { makeBook, libId1, libId2 } from '../../helpers/fixtures';

describe('BooksService', () => {
  let repo: sinon.SinonStubbedInstance<IBookRepository>;
  let feedCacheInvalidator: sinon.SinonStubbedInstance<IFeedCacheInvalidator>;
  let service: BooksService;

  beforeEach(() => {
    repo = {
      create: sinon.stub(),
      findById: sinon.stub(),
      findAll: sinon.stub(),
      update: sinon.stub(),
      delete: sinon.stub(),
      getFeed: sinon.stub(),
      getLatestUpdatedAt: sinon.stub(),
    };
    feedCacheInvalidator = {
      invalidateAllFeeds: sinon.stub(),
    };
    service = new BooksService(
      repo as unknown as IBookRepository,
      feedCacheInvalidator as unknown as IFeedCacheInvalidator
    );
  });

  afterEach(() => sinon.restore());

  // --- create ---

  describe('create', () => {
    it('creates a book when user is member of the library', async () => {
      const book = makeBook();
      repo.create.resolves(book);
      const publishedDate = new Date('1999-06-15T00:00:00.000Z');

      const result = await service.create(
        { title: 'T', author: 'A', authorCountry: 'US', publishedDate, pages: 100, library: libId1 },
        [libId1.toString()]
      );

      assert.deepEqual(result, book);
      sinon.assert.calledOnce(repo.create);
      sinon.assert.calledOnce(feedCacheInvalidator.invalidateAllFeeds);
    });

    it('throws ForbiddenError when user is not member of the library', async () => {
      await assert.rejects(
        () =>
          service.create(
            { title: 'T', author: 'A', authorCountry: 'US', publishedDate: new Date(), pages: 100, library: libId2 },
            [libId1.toString()]
          ),
        ForbiddenError
      );
      sinon.assert.notCalled(repo.create);
      sinon.assert.notCalled(feedCacheInvalidator.invalidateAllFeeds);
    });

    it('maps duplicate key errors to a business conflict error', async () => {
      repo.create.rejects(new DuplicateKeyError());

      await assert.rejects(
        () =>
          service.create(
            { title: 'T', author: 'A', authorCountry: 'US', publishedDate: new Date(), pages: 100, library: libId1 },
            [libId1.toString()]
          ),
        (err: unknown) =>
          err instanceof ConflictError &&
          err.code === ErrorCodes.BOOK_TITLE_EXISTS
      );
      sinon.assert.notCalled(feedCacheInvalidator.invalidateAllFeeds);
    });
  });

  // --- findById ---

  describe('findById', () => {
    it('returns book when found in user libraries', async () => {
      const book = makeBook();
      repo.findById.resolves(book);

      const result = await service.findById(book._id.toString(), [libId1.toString()]);
      assert.deepEqual(result, book);
    });

    it('throws NotFoundError when book does not exist', async () => {
      repo.findById.resolves(null);
      await assert.rejects(
        () => service.findById(new Types.ObjectId().toString(), [libId1.toString()]),
        NotFoundError
      );
    });
  });

  // --- update ---

  describe('update', () => {
    it('returns updated book', async () => {
      const book = makeBook({ title: 'Updated' });
      repo.update.resolves(book);

      const result = await service.update(book._id.toString(), [libId1.toString()], { title: 'Updated' });
      assert.equal(result.title, 'Updated');
      sinon.assert.calledOnce(feedCacheInvalidator.invalidateAllFeeds);
    });

    it('throws NotFoundError when book not found for update', async () => {
      repo.update.resolves(null);
      await assert.rejects(
        () => service.update(new Types.ObjectId().toString(), [libId1.toString()], { title: 'X' }),
        NotFoundError
      );
      sinon.assert.notCalled(feedCacheInvalidator.invalidateAllFeeds);
    });

    it('maps duplicate key errors to a business conflict error', async () => {
      repo.update.rejects(new DuplicateKeyError());

      await assert.rejects(
        () => service.update(new Types.ObjectId().toString(), [libId1.toString()], { title: 'Updated' }),
        (err: unknown) =>
          err instanceof ConflictError &&
          err.code === ErrorCodes.BOOK_TITLE_EXISTS
      );
      sinon.assert.notCalled(feedCacheInvalidator.invalidateAllFeeds);
    });
  });

  // --- delete ---

  describe('delete', () => {
    it('resolves without error when book deleted', async () => {
      repo.delete.resolves(true);
      await assert.doesNotReject(() =>
        service.delete(new Types.ObjectId().toString(), [libId1.toString()])
      );
      sinon.assert.calledOnce(feedCacheInvalidator.invalidateAllFeeds);
    });

    it('throws NotFoundError when book not found for delete', async () => {
      repo.delete.resolves(false);
      await assert.rejects(
        () => service.delete(new Types.ObjectId().toString(), [libId1.toString()]),
        NotFoundError
      );
      sinon.assert.notCalled(feedCacheInvalidator.invalidateAllFeeds);
    });
  });
});
