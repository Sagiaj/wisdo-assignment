import { ErrorCode, ErrorCodes, getErrorDefinition } from './error-codes';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;

  constructor(code: ErrorCode, message?: string) {
    const definition = getErrorDefinition(code);
    super(message ?? definition.message);
    this.statusCode = definition.statusCode;
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class NotFoundError extends AppError {
  constructor(code: ErrorCode = ErrorCodes.NOT_FOUND, message?: string) {
    super(code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(code: ErrorCode = ErrorCodes.FORBIDDEN, message?: string) {
    super(code, message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(code: ErrorCode = ErrorCodes.UNAUTHORIZED, message?: string) {
    super(code, message);
  }
}

export class ConflictError extends AppError {
  constructor(code: ErrorCode = ErrorCodes.CONFLICT, message?: string) {
    super(code, message);
  }
}

export class ValidationError extends AppError {
  constructor(code: ErrorCode = ErrorCodes.VALIDATION_ERROR, message?: string) {
    super(code, message);
  }
}

export class DuplicateKeyError extends Error {
  public readonly code = ErrorCodes.DUPLICATE_KEY;

  constructor(message?: string) {
    super(message ?? getErrorDefinition(ErrorCodes.DUPLICATE_KEY).message);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
