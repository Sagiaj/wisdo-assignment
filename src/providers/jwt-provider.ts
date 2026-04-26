import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { IJwtProvider, TokenPayload } from '../contracts';
import { config } from '../config';
import { ErrorCodes, UnauthorizedError } from '../utils';

export class JwtProvider implements IJwtProvider {
  public signAccessToken(payload: TokenPayload): string {
    return jwt.sign(payload, config.jwtSecret, {
      expiresIn: config.jwtAccessExpiresIn as jwt.SignOptions['expiresIn'],
      algorithm: 'HS256',
    });
  }

  public signRefreshToken(userId: Types.ObjectId): string {
    return jwt.sign({ sub: userId.toString() }, config.jwtSecret, {
      expiresIn: config.jwtRefreshExpiresIn as jwt.SignOptions['expiresIn'],
      algorithm: 'HS256',
    });
  }

  public verifyAccessToken(token: string): TokenPayload {
    try {
      return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as TokenPayload;
    } catch {
      throw new UnauthorizedError(ErrorCodes.INVALID_OR_EXPIRED_TOKEN);
    }
  }
}
