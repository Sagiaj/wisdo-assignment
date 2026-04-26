import { Types } from 'mongoose';
import { IBook } from '../../src/models';
import { FeedBookItem } from '../../src/contracts';

export const libId1 = new Types.ObjectId();
export const libId2 = new Types.ObjectId();
export const userId = new Types.ObjectId();

export function makeBook(overrides: Partial<IBook> = {}): IBook {
  return {
    _id: new Types.ObjectId(),
    title: 'Test Book',
    author: 'Test Author',
    authorCountry: 'US',
    publishedDate: new Date('2000-01-01'),
    pages: 300,
    library: libId1,
    ...overrides,
  } as unknown as IBook;
}

export function makeFeedBook(overrides: Partial<FeedBookItem> = {}): FeedBookItem {
  return {
    id: new Types.ObjectId().toString(),
    title: 'Test Book',
    author: 'Test Author',
    authorCountry: 'US',
    publishedDate: new Date('2000-01-01'),
    pages: 300,
    libraryId: libId1.toString(),
    ...overrides,
  };
}
