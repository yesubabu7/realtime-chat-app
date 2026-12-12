import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import { AppError } from '../common/AppError';
import { env } from '../config/env';
import { logger } from '../common/logger';

// Runs for any URL that no route matched.
export const notFoundHandler = (req: Request, _res: Response, next: NextFunction) => {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
};

// The one place that turns errors into HTTP responses.
// Express 5 forwards errors thrown in async handlers here automatically,
// so controllers just `throw` instead of wrapping everything in try/catch.
// Express recognises an error handler by its 4 parameters, so `_next` must stay.
export const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const { statusCode, message, details } = toHttpError(err);

  if (statusCode >= 500) {
    // req.log comes from pino-http and already carries the request id.
    (req.log ?? logger).error({ err }, 'Unhandled error');
  }

  res.status(statusCode).json({
    error: message,
    ...(details ? { details } : {}),
    // Stack traces help while developing, but must never leak in production.
    ...(env.NODE_ENV === 'development' && statusCode >= 500 && err instanceof Error
      ? { stack: err.stack }
      : {}),
  });
};

interface HttpError {
  statusCode: number;
  message: string;
  details?: { field: string; message: string }[];
}

const toHttpError = (err: unknown): HttpError => {
  // Request validation failed: tell the client exactly which fields are wrong.
  if (err instanceof ZodError) {
    return {
      statusCode: 400,
      message: 'Validation failed',
      details: err.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }

  if (err instanceof AppError) {
    return { statusCode: err.statusCode, message: err.message };
  }

  // An invalid ObjectId in a URL, e.g. /conversations/abc, is the client's mistake.
  if (err instanceof mongoose.Error.CastError) {
    return { statusCode: 400, message: `Invalid ${err.path}: ${String(err.value)}` };
  }

  if (err instanceof mongoose.Error.ValidationError) {
    return { statusCode: 400, message: err.message };
  }

  // Upload problems: file too big, too many files, wrong field name.
  if (err instanceof MulterError) {
    return err.code === 'LIMIT_FILE_SIZE'
      ? { statusCode: 413, message: 'File is too large' }
      : { statusCode: 400, message: err.message };
  }

  // Unique index violation, e.g. two users registering the same email at once.
  if (isMongoDuplicateKeyError(err)) {
    return { statusCode: 409, message: 'Resource already exists' };
  }

  // Malformed JSON body.
  if (err instanceof SyntaxError && 'body' in err) {
    return { statusCode: 400, message: 'Invalid JSON body' };
  }

  return { statusCode: 500, message: 'Internal server error' };
};

const isMongoDuplicateKeyError = (err: unknown) =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
