import { Router } from 'express';
import Joi from 'joi';
import { BooksController } from '../controllers';
import { validate, createAuthMiddleware } from '../middleware';
import { IJwtProvider } from '../../contracts';

const createBookSchema = Joi.object({
  title: Joi.string().trim().min(1).required(),
  author: Joi.string().trim().min(1).required(),
  authorCountry: Joi.string().trim().length(2).uppercase().required(),
  publishedDate: Joi.date().iso().required(),
  pages: Joi.number().integer().min(1).required(),
  library: Joi.string().hex().length(24).required(),
});

const updateBookSchema = Joi.object({
  title: Joi.string().trim().min(1),
  author: Joi.string().trim().min(1),
  authorCountry: Joi.string().trim().length(2).uppercase(),
  publishedDate: Joi.date().iso(),
  pages: Joi.number().integer().min(1),
}).min(1);

const paginationSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).default(20),
});

export function createBooksRouter(controller: BooksController, jwtProvider: IJwtProvider): Router {
  const router = Router();
  const auth = createAuthMiddleware(jwtProvider);

  router.use(auth);

  router.post('/', validate(createBookSchema), controller.create);
  router.get('/', validate(paginationSchema, 'query'), controller.findAll);
  router.get('/feed', validate(paginationSchema, 'query'), controller.getFeed);
  router.get('/:id', controller.findById);
  router.patch('/:id', validate(updateBookSchema), controller.update);
  router.delete('/:id', controller.delete);

  return router;
}
