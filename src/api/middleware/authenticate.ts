import { Request, Response, NextFunction } from 'express';
import { IJwtProvider, TokenPayload } from '../../contracts';
import { ErrorCodes, UnauthorizedError } from '../../utils';

declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

export function createAuthMiddleware(jwtProvider: IJwtProvider) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return next(new UnauthorizedError(ErrorCodes.MISSING_OR_MALFORMED_AUTH_HEADER));
    }
    const token = authHeader.slice(7);
    try {
      req.user = jwtProvider.verifyAccessToken(token);
      next();
    } catch (err) {
      next(err);
    }
  };
}
