import { IUserRepository } from '../../contracts';
import { User, IUser } from '../../models';

export class UserRepository implements IUserRepository {
  public async findByUsername(username: string): Promise<IUser | null> {
    return User.findOne({ username }).lean() as Promise<IUser | null>;
  }
}
