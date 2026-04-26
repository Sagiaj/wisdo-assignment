import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { IUserRepository, IJwtProvider, TokenPayload } from '../contracts';
import { RefreshToken, User } from '../models';
import { ErrorCodes, UnauthorizedError } from '../utils';

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
}

export class AuthService {
  constructor(
    private readonly _userRepository: IUserRepository,
    private readonly _jwtProvider: IJwtProvider
  ) {}

  public async login(username: string, password: string): Promise<LoginResult> {
    const user = await this._userRepository.findByUsername(username);
    if (!user) throw new UnauthorizedError(ErrorCodes.INVALID_CREDENTIALS);

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) throw new UnauthorizedError(ErrorCodes.INVALID_CREDENTIALS);

    const payload: TokenPayload = {
      sub: (user._id as Types.ObjectId).toString(),
      username: user.username,
      country: user.country,
      libraries: user.libraries.map((id) => id.toString()),
      role: user.role,
    };

    const accessToken = this._jwtProvider.signAccessToken(payload);
    const refreshTokenStr = this._jwtProvider.signRefreshToken(user._id as Types.ObjectId);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await RefreshToken.create({
      userId: user._id,
      token: refreshTokenStr,
      expiresAt,
    });

    return { accessToken, refreshToken: refreshTokenStr };
  }

  public async refresh(token: string): Promise<{ accessToken: string }> {
    const record = await RefreshToken.findOne({ token, expiresAt: { $gt: new Date() } });
    if (!record) throw new UnauthorizedError(ErrorCodes.INVALID_OR_EXPIRED_REFRESH_TOKEN);

    const userDoc = await User.findById(record.userId).lean();
    if (!userDoc) throw new UnauthorizedError(ErrorCodes.USER_NOT_FOUND);

    const user = await this._userRepository.findByUsername(userDoc.username);
    if (!user) throw new UnauthorizedError(ErrorCodes.USER_NOT_FOUND);

    const payload: TokenPayload = {
      sub: (user._id as Types.ObjectId).toString(),
      username: user.username,
      country: user.country,
      libraries: user.libraries.map((id) => id.toString()),
      role: user.role,
    };

    return { accessToken: this._jwtProvider.signAccessToken(payload) };
  }

  public async logout(token: string): Promise<void> {
    await RefreshToken.deleteOne({ token });
  }
}
