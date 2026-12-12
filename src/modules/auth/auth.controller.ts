import { Request, Response } from 'express';
import { AuthRequest, currentUser } from '../../middleware/auth';
import * as authService from './auth.service';

// Controllers only translate HTTP <-> service calls. No business rules here,
// and no try/catch: thrown errors go to the central error handler.

export const register = async (req: Request, res: Response) => {
  const result = await authService.register(req.body ?? {});
  res.status(201).json(result);
};

export const login = async (req: Request, res: Response) => {
  const result = await authService.login(req.body ?? {});
  res.json(result);
};

export const me = async (req: AuthRequest, res: Response) => {
  res.json(await authService.getProfile(currentUser(req).id));
};

export const searchUsers = async (req: AuthRequest, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  res.json(await authService.searchUsers(currentUser(req).id, search));
};
