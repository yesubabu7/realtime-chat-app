import { NextFunction, Request, Response } from 'express';

// NoSQL injection defence. Without it, a login body like
//   { "email": { "$ne": null }, "password": "..." }
// would turn `User.findOne({ email })` into "find any user".
// Removes every key that starts with "$" or contains "." from the body,
// at any depth. Zod validation already rejects non-string emails on the
// routes it covers; this is a second layer for everything else.
const clean = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !key.startsWith('$') && !key.includes('.'))
        .map(([key, inner]) => [key, clean(inner)]),
    );
  }
  return value;
};

export const sanitizeBody = (req: Request, _res: Response, next: NextFunction) => {
  if (req.body && typeof req.body === 'object') {
    req.body = clean(req.body);
  }
  next();
};
