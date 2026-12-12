import { NextFunction, Request, Response } from 'express';
import { z, ZodType } from 'zod';

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

// Validates and cleans request input before the controller runs.
// After this middleware, req.body / req.query / req.params hold the parsed
// values: right types, defaults applied, unknown fields removed. A ZodError
// goes to the error handler and becomes a 400 with per-field messages.
export const validate =
  (schemas: Schemas) => (req: Request, _res: Response, next: NextFunction) => {
    if (schemas.params) {
      req.params = schemas.params.parse(req.params) as Request['params'];
    }
    if (schemas.query) {
      // In Express 5 req.query is a read-only getter, so shadow it instead.
      Object.defineProperty(req, 'query', {
        value: schemas.query.parse(req.query),
        writable: true,
        enumerable: true,
      });
    }
    if (schemas.body) {
      req.body = schemas.body.parse(req.body ?? {});
    }
    next();
  };

// Reusable building blocks.
export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'must be a valid id');
export const idParams = z.object({ id: objectId });
