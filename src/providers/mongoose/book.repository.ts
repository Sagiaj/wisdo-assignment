import { Types } from 'mongoose';
import { IBookRepository, CreateBookDto, UpdateBookDto, FeedQuery, FeedResult, FeedBookItem } from '../../contracts';
import { Book, IBook } from '../../models';
import { DuplicateKeyError } from '../../utils';

export class BookRepository implements IBookRepository {
  public async create(dto: CreateBookDto): Promise<IBook> {
    try {
      return await Book.create(dto);
    } catch (err: any) {
      if (err.code === 11000) throw new DuplicateKeyError();
      throw err;
    }
  }

  public async findById(id: string, libraryIds: Types.ObjectId[]): Promise<IBook | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return Book.findOne({ _id: id, library: { $in: libraryIds } }).lean() as Promise<IBook | null>;
  }

  public async findAll(
    libraryIds: Types.ObjectId[],
    page: number,
    limit: number
  ): Promise<{ books: IBook[]; total: number }> {
    const filter = { library: { $in: libraryIds } };
    const [books, total] = await Promise.all([
      Book.find(filter).skip((page - 1) * limit).limit(limit).lean(),
      Book.countDocuments(filter),
    ]);
    return { books: books as unknown as IBook[], total };
  }

  public async update(id: string, libraryIds: Types.ObjectId[], dto: UpdateBookDto): Promise<IBook | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    try {
      return Book.findOneAndUpdate(
        { _id: id, library: { $in: libraryIds } },
        { $set: dto },
        { new: true, runValidators: true }
      ).lean() as Promise<IBook | null>;
    } catch (err: any) {
      if (err.code === 11000) throw new DuplicateKeyError();
      throw err;
    }
  }

  public async delete(id: string, libraryIds: Types.ObjectId[]): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const result = await Book.deleteOne({ _id: id, library: { $in: libraryIds } });
    return result.deletedCount === 1;
  }

  public async getLatestUpdatedAt(libraryIds: Types.ObjectId[]): Promise<Date | null> {
    const result = await Book.findOne({ library: { $in: libraryIds } })
      .sort({ updatedAt: -1 })
      .select('updatedAt')
      .lean();
    return result ? (result as any).updatedAt : null;
  }

  public async getFeed({ libraryIds, userCountry, page, limit }: FeedQuery): Promise<FeedResult> {
    const filter = { library: { $in: libraryIds } };

    // Pass 1: get min/max bounds needed to normalise scores relative to this user's collection
    const [bounds] = await Book.aggregate([
      { $match: filter },
      { $group: {
          _id:      null,
          minPages: { $min: '$pages' },
          maxPages: { $max: '$pages' },
          minDate:  { $min: '$publishedDate' },
          maxDate:  { $max: '$publishedDate' },
      }},
    ]);

    if (!bounds) return { books: [] };

    const pageRange = bounds.maxPages - bounds.minPages || 1;
    const dateRange = bounds.maxDate.getTime() - bounds.minDate.getTime() || 1;

    // Pass 2: score every book relative to the bounds, sort, paginate
    const books = await Book.aggregate<FeedBookItem>([
      { $match: filter },
      { $addFields: {
          isSameCountry: { $eq: ['$authorCountry', userCountry] },
          score: { $add: [
            { $multiply: [0.8, { $divide: [{ $subtract: ['$pages',        bounds.minPages] }, pageRange] }] },
            { $multiply: [0.2, { $divide: [{ $subtract: ['$publishedDate', bounds.minDate ] }, dateRange] }] },
          ]},
      }},
      { $sort:    { isSameCountry: -1, score: -1 } },
      { $skip:    (page - 1) * limit },
      { $limit:   limit },
      { $project: { _id: 0, id: { $toString: '$_id' }, title: 1, author: 1, authorCountry: 1, publishedDate: 1, pages: 1, libraryId: { $toString: '$library' } } },
    ]).option({ allowDiskUse: true });

    return { books };
  }
}
