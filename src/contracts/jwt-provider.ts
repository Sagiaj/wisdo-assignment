import { Types } from 'mongoose';
import { UserRole } from '../models';

export interface TokenPayload {
  sub: string;
  username: string;
  country: string;
  libraries: string[];
  role: UserRole;
}

export interface IJwtProvider {
  signAccessToken(payload: TokenPayload): string;
  signRefreshToken(userId: Types.ObjectId): string;
  verifyAccessToken(token: string): TokenPayload;
}
