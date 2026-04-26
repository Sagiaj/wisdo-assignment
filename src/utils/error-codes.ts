export const ErrorCodes = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_ID_FORMAT: 'INVALID_ID_FORMAT',
  UNAUTHORIZED: 'UNAUTHORIZED',
  MISSING_OR_MALFORMED_AUTH_HEADER: 'MISSING_OR_MALFORMED_AUTH_HEADER',
  INVALID_OR_EXPIRED_TOKEN: 'INVALID_OR_EXPIRED_TOKEN',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  INVALID_OR_EXPIRED_REFRESH_TOKEN: 'INVALID_OR_EXPIRED_REFRESH_TOKEN',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  FORBIDDEN: 'FORBIDDEN',
  LIBRARY_ACCESS_FORBIDDEN: 'LIBRARY_ACCESS_FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  BOOK_NOT_FOUND: 'BOOK_NOT_FOUND',
  CONFLICT: 'CONFLICT',
  BOOK_TITLE_EXISTS: 'BOOK_TITLE_EXISTS',
  DUPLICATE_KEY: 'DUPLICATE_KEY',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export interface ErrorDefinition {
  message: string;
  statusCode: number;
}

export const ERROR_DEFINITIONS: Record<ErrorCode, ErrorDefinition> = {
  [ErrorCodes.VALIDATION_ERROR]: {
    message: 'Validation error',
    statusCode: 400,
  },
  [ErrorCodes.INVALID_ID_FORMAT]: {
    message: 'Invalid ID format',
    statusCode: 400,
  },
  [ErrorCodes.UNAUTHORIZED]: {
    message: 'Unauthorized',
    statusCode: 401,
  },
  [ErrorCodes.MISSING_OR_MALFORMED_AUTH_HEADER]: {
    message: 'Missing or malformed Authorization header',
    statusCode: 401,
  },
  [ErrorCodes.INVALID_OR_EXPIRED_TOKEN]: {
    message: 'Invalid or expired token',
    statusCode: 401,
  },
  [ErrorCodes.INVALID_CREDENTIALS]: {
    message: 'Invalid credentials',
    statusCode: 401,
  },
  [ErrorCodes.INVALID_OR_EXPIRED_REFRESH_TOKEN]: {
    message: 'Invalid or expired refresh token',
    statusCode: 401,
  },
  [ErrorCodes.USER_NOT_FOUND]: {
    message: 'User not found',
    statusCode: 401,
  },
  [ErrorCodes.FORBIDDEN]: {
    message: 'Forbidden',
    statusCode: 403,
  },
  [ErrorCodes.LIBRARY_ACCESS_FORBIDDEN]: {
    message: 'You are not a member of this library',
    statusCode: 403,
  },
  [ErrorCodes.NOT_FOUND]: {
    message: 'Not found',
    statusCode: 404,
  },
  [ErrorCodes.BOOK_NOT_FOUND]: {
    message: 'Book not found',
    statusCode: 404,
  },
  [ErrorCodes.CONFLICT]: {
    message: 'Conflict',
    statusCode: 409,
  },
  [ErrorCodes.BOOK_TITLE_EXISTS]: {
    message: 'A book with this title already exists in this library',
    statusCode: 409,
  },
  [ErrorCodes.DUPLICATE_KEY]: {
    message: 'Duplicate key',
    statusCode: 409,
  },
  [ErrorCodes.INTERNAL_ERROR]: {
    message: 'Internal server error',
    statusCode: 500,
  },
};

export function getErrorDefinition(code: ErrorCode): ErrorDefinition {
  return ERROR_DEFINITIONS[code];
}
