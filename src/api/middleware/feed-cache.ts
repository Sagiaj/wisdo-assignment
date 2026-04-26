import { Request, Response, NextFunction } from 'express';
import { config } from '../../config';

export function feedCacheMiddleware(etag: string, res: Response): boolean {
  res.setHeader('Cache-Control', `private, max-age=${config.feedCacheTtlSeconds}`);
  res.setHeader('ETag', etag);

  const clientEtag = res.req?.headers?.['if-none-match'];
  if (clientEtag && clientEtag === etag) {
    res.status(304).end();
    return true;
  }
  return false;
}
