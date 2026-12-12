import { Request, Response, NextFunction } from 'express';
import { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from '../common/AppError';
import { verifyAccessToken, VerifiedToken } from '../modules/auth/token';
import { UserRole } from '../modules/auth/user.model';

// Generic over route params, so req.params.id is typed as a string in controllers.
export interface AuthRequest<Params = ParamsDictionary> extends Request<Params> {
  user?: VerifiedToken;
}

const readBearerToken = (req: Request) => {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
};

// Reads "Authorization: Bearer <token>", verifies it (signature, expiry and
// Redis revocation list) and puts the user on req.user.
export const authMiddleware = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const token = readBearerToken(req);
  if (!token) {
    throw AppError.unauthorized('No token provided');
  }

  try {
    req.user = await verifyAccessToken(token);
  } catch {
    // The frontend reacts to this 401 by calling /auth/refresh and retrying.
    throw AppError.unauthorized('Invalid or expired token');
  }
  next();
};

// Like authMiddleware, but a missing or bad token is fine (used by logout,
// which must work even after the access token expired).
export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const token = readBearerToken(req);
  if (token) {
    req.user = await verifyAccessToken(token).catch(() => undefined);
  }
  next();
};

// Role-based access control for platform roles, used after authMiddleware.
export const requireRole =
  (...roles: UserRole[]) =>
  (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw AppError.forbidden('You do not have permission to do this');
    }
    next();
  };

// For routes behind authMiddleware: returns the logged-in user or fails loudly.
export const currentUser = (req: AuthRequest): VerifiedToken => {
  if (!req.user) throw AppError.unauthorized();
  return req.user;
};
