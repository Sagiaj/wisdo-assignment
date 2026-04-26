import { Types } from 'mongoose';
import { IBookRepository, CreateBookDto, UpdateBookDto, IFeedCacheInvalidator } from '../contracts';
import { IBook } from '../models';
import { ConflictError, DuplicateKeyError, ErrorCodes, ForbiddenError, NotFoundError, ValidationError } from '../utils';

export interface BookListResult {
  books: IBook[];
  total: number;
  page: number;
  limit: number;
}

export class BooksService {
  constructor(
    private readonly _bookRepository: IBookRepository,
    private readonly _feedCacheInvalidator: IFeedCacheInvalidator
  ) {}

  public async create(dto: CreateBookDto, userLibraries: string[]): Promise<IBook> {
    if (!userLibraries.includes(dto.library.toString())) {
      throw new ForbiddenError(ErrorCodes.LIBRARY_ACCESS_FORBIDDEN);
    }
    try {
      const book = await this._bookRepository.create(dto);
      await this._feedCacheInvalidator.invalidateAllFeeds();
      return book;
    } catch (err) {
      this._throwMappedRepositoryError(err);
    }
  }

  public async findById(id: string, userLibraries: string[]): Promise<IBook> {
    if (!Types.ObjectId.isValid(id)) throw new ValidationError(ErrorCodes.INVALID_ID_FORMAT);
    const libraryIds = userLibraries.map((lid) => new Types.ObjectId(lid));
    const book = await this._bookRepository.findById(id, libraryIds);
    if (!book) throw new NotFoundError(ErrorCodes.BOOK_NOT_FOUND);
    return book;
  }

  public async findAll(userLibraries: string[], page: number, limit: number): Promise<BookListResult> {
    const libraryIds = userLibraries.map((lid) => new Types.ObjectId(lid));
    const { books, total } = await this._bookRepository.findAll(libraryIds, page, limit);
    return { books, total, page, limit };
  }

  public async update(id: string, userLibraries: string[], dto: UpdateBookDto): Promise<IBook> {
    if (!Types.ObjectId.isValid(id)) throw new ValidationError(ErrorCodes.INVALID_ID_FORMAT);
    const libraryIds = userLibraries.map((lid) => new Types.ObjectId(lid));
    try {
      const book = await this._bookRepository.update(id, libraryIds, dto);
      if (!book) throw new NotFoundError(ErrorCodes.BOOK_NOT_FOUND);
      await this._feedCacheInvalidator.invalidateAllFeeds();
      return book;
    } catch (err) {
      this._throwMappedRepositoryError(err);
    }
  }

  public async delete(id: string, userLibraries: string[]): Promise<void> {
    if (!Types.ObjectId.isValid(id)) throw new ValidationError(ErrorCodes.INVALID_ID_FORMAT);
    const libraryIds = userLibraries.map((lid) => new Types.ObjectId(lid));
    const deleted = await this._bookRepository.delete(id, libraryIds);
    if (!deleted) throw new NotFoundError(ErrorCodes.BOOK_NOT_FOUND);
    await this._feedCacheInvalidator.invalidateAllFeeds();
  }

  private _throwMappedRepositoryError(err: unknown): never {
    if (err instanceof DuplicateKeyError) {
      throw new ConflictError(ErrorCodes.BOOK_TITLE_EXISTS);
    }
    throw err;
  }

}
