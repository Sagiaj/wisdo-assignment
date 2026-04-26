export interface IFeedCacheInvalidator {
  invalidateAllFeeds(): Promise<void>;
}
