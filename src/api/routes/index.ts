import { Router } from 'express';
import { Store } from 'express-rate-limit';
import Joi from 'joi';
import { AuthController, BooksController } from '../controllers';
import { IJwtProvider } from '../../contracts';
import { createAuthMiddleware, validate } from '../middleware';
import { createAuthRouter } from './auth.routes';
import { createBooksRouter } from './books.routes';

const paginationSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).default(20),
});

export function createRouter(
  authController: AuthController,
  booksController: BooksController,
  jwtProvider: IJwtProvider,
  loginRateLimitStore?: Store
): Router {
  const router = Router();
  const auth = createAuthMiddleware(jwtProvider);

  router.use('/auth', createAuthRouter(authController, loginRateLimitStore));
  router.use('/books', createBooksRouter(booksController, jwtProvider));

  // /feed is a top-level protected route
  router.get('/feed', auth, validate(paginationSchema, 'query'), booksController.getFeed);

  return router;
}
