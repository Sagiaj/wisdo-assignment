import express from 'express';
import helmet from 'helmet';
import { Store } from 'express-rate-limit';
import { AuthController, BooksController } from './controllers';
import { IJwtProvider } from '../contracts';
import { errorHandler, createRateLimiter } from './middleware';
import { createRouter } from './routes';

export function createApp(
  authController: AuthController,
  booksController: BooksController,
  jwtProvider: IJwtProvider,
  globalRateLimitStore?: Store,
  loginRateLimitStore?: Store
): express.Application {
  const app = express();

  app.use(helmet());
  app.use(express.json());
  app.use(createRateLimiter(globalRateLimitStore));

  app.get('/api/health', (_req, res) => res.status(200).json({ status: 'ok' }));
  app.use('/api', createRouter(authController, booksController, jwtProvider, loginRateLimitStore));

  app.use(errorHandler);

  return app;
}
