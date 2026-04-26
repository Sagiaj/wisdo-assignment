import { Schema, model, Document, Types } from 'mongoose';

export type UserRole = 'admin' | 'user';

export interface IUser extends Document {
  _id: Types.ObjectId;
  username: string;
  passwordHash: string;
  country: string;
  libraries: Types.ObjectId[];
  role: UserRole;
}

const UserSchema = new Schema<IUser>(
  {
    username: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    country: { type: String, required: true, trim: true },
    libraries: [{ type: Schema.Types.ObjectId, ref: 'Library' }],
    role: { type: String, enum: ['admin', 'user'], default: 'user' },
  },
  { timestamps: true }
);

UserSchema.index({ username: 1 }, { unique: true });

export const User = model<IUser>('User', UserSchema);
