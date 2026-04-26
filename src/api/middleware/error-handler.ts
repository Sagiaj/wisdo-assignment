import { NextFunction, Request, Response } from 'express';
import { Error as MongooseError } from 'mongoose';
import { MongoServerError } from 'mongodb';
import { AppError, ErrorCodes, getErrorDefinition } from '../../utils';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  // Domain errors
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
    return;
  }

  // Mongoose validation failures
  if (err instanceof MongooseError.ValidationError) {
    const messages = Object.values(err.errors).map((e) => e.message).join('; ');
    res.status(getErrorDefinition(ErrorCodes.VALIDATION_ERROR).statusCode).json({
      error: {
        code: ErrorCodes.VALIDATION_ERROR,
        message: messages,
      },
    });
    return;
  }

  // Mongoose bad ObjectId
  if (err instanceof MongooseError.CastError) {
    res.status(getErrorDefinition(ErrorCodes.INVALID_ID_FORMAT).statusCode).json({
      error: {
        code: ErrorCodes.INVALID_ID_FORMAT,
        message: getErrorDefinition(ErrorCodes.INVALID_ID_FORMAT).message,
      },
    });
    return;
  }

  // MongoDB duplicate key
  if (err instanceof MongoServerError && err.code === 11000) {
    res.status(getErrorDefinition(ErrorCodes.CONFLICT).statusCode).json({
      error: {
        code: ErrorCodes.CONFLICT,
        message: getErrorDefinition(ErrorCodes.CONFLICT).message,
      },
    });
    return;
  }

  console.error('Unhandled error:', err);
  res.status(getErrorDefinition(ErrorCodes.INTERNAL_ERROR).statusCode).json({
    error: {
      code: ErrorCodes.INTERNAL_ERROR,
      message: getErrorDefinition(ErrorCodes.INTERNAL_ERROR).message,
    },
  });
}
