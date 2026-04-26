import { Router } from 'express';
import Joi from 'joi';
import { Store } from 'express-rate-limit';
import { AuthController } from '../controllers';
import { validate, createLoginRateLimiter } from '../middleware';

const loginSchema = Joi.object({
  username: Joi.string().required(),
  password: Joi.string().required(),
});

const refreshSchema = Joi.object({
  refreshToken: Joi.string().required(),
});

export function createAuthRouter(controller: AuthController, store?: Store): Router {
  const router = Router();
  const loginLimiter = createLoginRateLimiter(store);

  router.post('/login', loginLimiter, validate(loginSchema), controller.login);
  router.post('/refresh', validate(refreshSchema), controller.refresh);
  router.post('/logout', validate(refreshSchema), controller.logout);

  return router;
}
