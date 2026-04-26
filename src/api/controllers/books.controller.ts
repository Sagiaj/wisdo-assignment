import { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { BooksService, FeedService } from '../../services';
import { feedCacheMiddleware } from '../middleware';
import { config } from '../../config';

export class BooksController {
  constructor(
    private readonly _booksService: BooksService,
    private readonly _feedService: FeedService
  ) {}

  public create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { title, author, authorCountry, publishedDate, pages, library } = req.body;
      const book = await this._booksService.create(
        {
          title,
          author,
          authorCountry,
          publishedDate: new Date(publishedDate),
          pages,
          library: new Types.ObjectId(library),
        },
        req.user!.libraries
      );
      res.status(201).json(book);
    } catch (err) {
      next(err);
    }
  };

  public findAll = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const page = Number(req.query.page) || 1;
      const limit = Math.min(Number(req.query.limit) || config.feedDefaultLimit, config.feedMaxLimit);
      const result = await this._booksService.findAll(req.user!.libraries, page, limit);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public findById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const book = await this._booksService.findById(req.params.id, req.user!.libraries);
      res.status(200).json(book);
    } catch (err) {
      next(err);
    }
  };

  public update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const dto = { ...req.body };
      if (dto.publishedDate) {
        dto.publishedDate = new Date(dto.publishedDate);
      }
      const book = await this._booksService.update(req.params.id, req.user!.libraries, dto);
      res.status(200).json(book);
    } catch (err) {
      next(err);
    }
  };

  public delete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this._booksService.delete(req.params.id, req.user!.libraries);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  };

  public getFeed = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const page = Number(req.query.page) || 1;
      const limit = Math.min(Number(req.query.limit) || config.feedDefaultLimit, config.feedMaxLimit);

      const result = await this._feedService.getFeed(
        req.user!.sub,
        req.user!.libraries,
        req.user!.country,
        page,
        limit
      );

      if (feedCacheMiddleware(result.etag, res)) return;

      res.status(200).json({ books: result.books, page, limit });
    } catch (err) {
      next(err);
    }
  };
}
