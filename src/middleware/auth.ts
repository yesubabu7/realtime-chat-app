import { Request, Response, NextFunction } from 'express';
import { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from '../common/AppError';
import { verifyToken, TokenPayload } from '../modules/auth/token';

// Generic over route params, so req.params.id is typed as a string in controllers.
export interface AuthRequest<Params = ParamsDictionary> extends Request<Params> {
  user?: TokenPayload;
}

// Reads "Authorization: Bearer <token>", verifies it and puts the user on req.user.
export const authMiddleware = (req: AuthRequest, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw AppError.unauthorized('No token provided');
  }

  try {
    req.user = verifyToken(header.slice('Bearer '.length));
  } catch {
    throw AppError.unauthorized('Invalid token');
  }
  next();
};

// For routes behind authMiddleware: returns the logged-in user or fails loudly.
export const currentUser = (req: AuthRequest): TokenPayload => {
  if (!req.user) throw AppError.unauthorized();
  return req.user;
};
