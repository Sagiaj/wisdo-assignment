import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../../services';

export class AuthController {
  constructor(private readonly _authService: AuthService) {}

  public login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { username, password } = req.body;
      const result = await this._authService.login(username, password);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { refreshToken } = req.body;
      const result = await this._authService.refresh(refreshToken);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { refreshToken } = req.body;
      await this._authService.logout(refreshToken);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  };
}
