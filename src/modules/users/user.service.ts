import { isValidObjectId } from 'mongoose';
import { AppError } from '../../common/AppError';
import { publicUrl } from '../../common/storage';
import { redisClient } from '../../config/redis';
import { IUser, User } from '../auth/user.model';

export const toProfile = (user: IUser, online?: boolean) => ({
  _id: String(user._id),
  username: user.username,
  bio: user.bio ?? '',
  avatarUrl: user.avatarKey ? publicUrl(user.avatarKey) : null,
  lastSeenAt: user.lastSeenAt ?? null,
  online: online ?? false,
});

export const getProfile = async (userId: string) => {
  if (!isValidObjectId(userId)) throw AppError.badRequest('Invalid user id');
  const user = await User.findById(userId);
  if (!user) throw AppError.notFound('User not found');
  const online = (await redisClient.get(`online:${userId}`)) === 'true';
  return toProfile(user, online);
};

export const updateProfile = async (userId: string, input: { bio?: string }) => {
  const user = await User.findByIdAndUpdate(userId, { $set: input }, { new: true });
  if (!user) throw AppError.notFound('User not found');
  return toProfile(user);
};

// Called when a user's last open tab disconnects.
export const touchLastSeen = (userId: string) =>
  User.updateOne({ _id: userId }, { lastSeenAt: new Date() });
