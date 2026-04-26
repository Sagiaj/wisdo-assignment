import { Types } from 'mongoose';
import { IBook } from '../models';

export interface CreateBookDto {
  title: string;
  author: string;
  authorCountry: string;
  publishedDate: Date;
  pages: number;
  library: Types.ObjectId;
}

export interface UpdateBookDto {
  title?: string;
  author?: string;
  authorCountry?: string;
  publishedDate?: Date;
  pages?: number;
}

export interface FeedQuery {
  libraryIds: Types.ObjectId[];
  userCountry: string;
  page: number;
  limit: number;
}

export interface FeedResult {
  books: FeedBookItem[];
}

export interface FeedBookItem {
  id: string;
  title: string;
  author: string;
  authorCountry: string;
  publishedDate: Date;
  pages: number;
  libraryId: string;
}

export interface IBookRepository {
  create(dto: CreateBookDto): Promise<IBook>;
  findById(id: string, libraryIds: Types.ObjectId[]): Promise<IBook | null>;
  findAll(libraryIds: Types.ObjectId[], page: number, limit: number): Promise<{ books: IBook[]; total: number }>;
  update(id: string, libraryIds: Types.ObjectId[], dto: UpdateBookDto): Promise<IBook | null>;
  delete(id: string, libraryIds: Types.ObjectId[]): Promise<boolean>;
  getFeed(query: FeedQuery): Promise<FeedResult>;
  getLatestUpdatedAt(libraryIds: Types.ObjectId[]): Promise<Date | null>;
}
