import { Schema, model, Document, Types } from 'mongoose';

export interface IBook extends Document {
  _id: Types.ObjectId;
  title: string;
  author: string;
  authorCountry: string;
  publishedDate: Date;
  pages: number;
  library: Types.ObjectId;
}

const BookSchema = new Schema<IBook>(
  {
    title: { type: String, required: true, trim: true },
    author: { type: String, required: true, trim: true },
    // Not in original spec — required for feed country-ranking at scale.
    // Storing as a dedicated indexed field avoids parsing free-text at query time.
    authorCountry: { type: String, required: true, trim: true },
    publishedDate: { type: Date, required: true },
    pages: { type: Number, required: true, min: 1 },
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
  },
  { timestamps: true }
);

// Primary filter for all queries — hits first on every CRUD + feed $match
BookSchema.index({ library: 1 });

// Feed scan locality: library → country group → page length (dominant score factor)
BookSchema.index({ library: 1, authorCountry: 1, pages: -1 });

// Integrity + CRUD title lookups within a library
BookSchema.index({ library: 1, title: 1 }, { unique: true });

export const Book = model<IBook>('Book', BookSchema);
