import crypto from 'crypto';
import { Types } from 'mongoose';
import { IBookRepository, ICacheProvider, FeedBookItem, IFeedCacheInvalidator } from '../contracts';
import { config } from '../config';

export interface FeedServiceResult {
  books: FeedBookItem[];
  etag: string;
}

export class FeedService implements IFeedCacheInvalidator {
  constructor(
    private readonly _bookRepository: IBookRepository,
    private readonly _cache: ICacheProvider
  ) {}

  public async getFeed(
    userId: string,
    userLibraries: string[],
    userCountry: string,
    page: number,
    limit: number
  ): Promise<FeedServiceResult> {
    if (userLibraries.length === 0) {
      return { books: [], etag: `"empty:${userId}"` };
    }

    const clampedLimit = Math.min(limit, config.feedMaxLimit);
    const cacheKey = `feed:${userId}:${page}:${clampedLimit}`;

    const cached = await this._cache.get(cacheKey);
    if (cached) {
      const books: FeedBookItem[] = JSON.parse(cached);
      return { books, etag: this._computeEtag(books) };
    }

    const libraryIds = userLibraries.map((id) => new Types.ObjectId(id));
    const { books } = await this._bookRepository.getFeed({ libraryIds, userCountry, page, limit: clampedLimit });

    await this._cache.set(cacheKey, JSON.stringify(books), config.feedCacheTtlSeconds);

    return { books, etag: this._computeEtag(books) };
  }

  public async invalidateUserFeed(userId: string): Promise<void> {
    await this._cache.delByPrefix(`feed:${userId}:`);
  }

  public async invalidateAllFeeds(): Promise<void> {
    await this._cache.delByPrefix('feed:');
  }

  private _computeEtag(books: FeedBookItem[]): string {
    const hash = crypto.createHash('sha256').update(JSON.stringify(books)).digest('hex').slice(0, 16);
    return `"${hash}"`;
  }
}
