import { Response } from 'express';
import { AppError } from '../../common/AppError';
import { AuthRequest, currentUser } from '../../middleware/auth';
import { saveAvatar } from '../uploads/upload.service';
import * as userService from './user.service';

export const me = async (req: AuthRequest, res: Response) => {
  res.json(await userService.getProfile(currentUser(req).id));
};

export const updateMe = async (req: AuthRequest, res: Response) => {
  res.json(await userService.updateProfile(currentUser(req).id, req.body));
};

export const uploadAvatar = async (req: AuthRequest, res: Response) => {
  if (!req.file) throw AppError.badRequest('No file uploaded (field name: "avatar")');
  res.status(201).json({ avatarUrl: await saveAvatar(currentUser(req).id, req.file) });
};

export const getById = async (req: AuthRequest<{ id: string }>, res: Response) => {
  res.json(await userService.getProfile(req.params.id));
};
