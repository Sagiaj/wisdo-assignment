import { IUser } from '../models';

export interface IUserRepository {
  findByUsername(username: string): Promise<IUser | null>;
}
