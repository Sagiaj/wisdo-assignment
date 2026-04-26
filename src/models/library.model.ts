import { Schema, model, Document, Types } from 'mongoose';

export interface ILibrary extends Document {
  _id: Types.ObjectId;
  name: string;
  location: string;
}

const LibrarySchema = new Schema<ILibrary>(
  {
    name: { type: String, required: true, trim: true },
    location: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

LibrarySchema.index({ name: 1, location: 1 }, { unique: true });

export const Library = model<ILibrary>('Library', LibrarySchema);
