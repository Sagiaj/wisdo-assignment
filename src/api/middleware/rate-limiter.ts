import rateLimit, { Store } from 'express-rate-limit';
import { config } from '../../config';

export function createRateLimiter(store?: Store) {
  return rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    ...(store ? { store } : {}),
  });
}

export function createLoginRateLimiter(store?: Store) {
  return rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitLoginMax,
    standardHeaders: true,
    legacyHeaders: false,
    ...(store ? { store } : {}),
  });
}
