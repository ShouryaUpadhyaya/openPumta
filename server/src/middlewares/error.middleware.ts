import { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/ApiError.js';
import { Prisma } from '../../generated/prisma/client.js';

const errorHandler = (err: any, req: Request, res: Response, _next: NextFunction) => {
  let error = err;
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002':
        error = new ApiError(409, 'Duplicate field value');
        break;

      case 'P2025':
        error = new ApiError(404, 'Record not found');
        break;

      default:
        console.error('Prisma Error Code:', err.code);
        console.error('Prisma Meta:', err.meta);
        error = new ApiError(400, `Database error: ${err.code}`);
        break;
    }
  } else if (err instanceof Prisma.PrismaClientValidationError) {
    // A value of the wrong type reached a query, e.g. an id of "abc". The error's own message
    // is the whole query plus a source excerpt, so log it and send something readable.
    console.error(`${req.method} ${req.originalUrl}:`, err);
    error = new ApiError(400, 'Invalid request data');
  }

  if (!(error instanceof ApiError)) {
    const statusCode =
      error.statusCode || (error.name === 'PrismaClientKnownRequestError' ? 400 : 500);
    if (statusCode >= 500) console.error(`${req.method} ${req.originalUrl}:`, err);
    const message = statusCode < 500 && error.message ? error.message : 'Internal Server Error';
    error = new ApiError(statusCode, message, error?.errors || [], err.stack);
  }

  const response = {
    ...error,
    message: error.message,
    ...(process.env.NODE_ENV === 'development' ? { stack: error.stack } : {}),
  };

  return res.status(error.statusCode).json(response);
};

export { errorHandler };
