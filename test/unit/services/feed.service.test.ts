import { strict as assert } from 'assert';
import sinon from 'sinon';
import { FeedService } from '../../../src/services';
import { IBookRepository } from '../../../src/contracts';
import { MemoryCacheProvider } from '../../../src/providers';
import { makeFeedBook, libId1, userId } from '../../helpers/fixtures';

describe('FeedService', () => {
  let repo: sinon.SinonStubbedInstance<IBookRepository>;
  let cache: sinon.SinonStubbedInstance<MemoryCacheProvider>;
  let service: FeedService;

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
    cache = sinon.createStubInstance(MemoryCacheProvider);
    cache.get.resolves(null);
    service = new FeedService(repo as unknown as IBookRepository, cache);
  });

  afterEach(() => sinon.restore());

  it('returns empty array when user has no library memberships', async () => {
    const result = await service.getFeed(userId.toString(), [], 'US', 1, 20);
    assert.deepEqual(result.books, []);
    sinon.assert.notCalled(repo.getFeed);
  });

  it('returns ranked books from repository on cache miss', async () => {
    const books = [makeFeedBook({ authorCountry: 'US' }), makeFeedBook({ authorCountry: 'BR' })];
    repo.getFeed.resolves({ books });

    const result = await service.getFeed(userId.toString(), [libId1.toString()], 'US', 1, 20);

    assert.equal(result.books.length, 2);
    assert.ok(typeof result.etag === 'string' && result.etag.length > 0, 'etag is present');
    sinon.assert.calledOnceWithMatch(repo.getFeed, { userCountry: 'US', page: 1, limit: 20 });
    sinon.assert.calledOnce(cache.set);
  });

  it('returns cached result and skips repository on cache hit', async () => {
    const books = [makeFeedBook({ authorCountry: 'US' })];
    cache.get.resolves(JSON.stringify(books));

    const result = await service.getFeed(userId.toString(), [libId1.toString()], 'US', 1, 20);

    assert.equal(result.books.length, 1);
    sinon.assert.notCalled(repo.getFeed);
    sinon.assert.notCalled(cache.set);
  });

  it('clamps limit to feedMaxLimit (100)', async () => {
    repo.getFeed.resolves({ books: [] });

    await service.getFeed(userId.toString(), [libId1.toString()], 'US', 1, 9999);

    const call = repo.getFeed.firstCall.args[0];
    assert.equal(call.limit, 100);
  });

  it('invalidates all feed cache entries on demand', async () => {
    await service.invalidateAllFeeds();
    sinon.assert.calledOnceWithExactly(cache.delByPrefix, 'feed:');
  });
});
