import { compare, hash } from 'bcryptjs';
import { AppError } from '../../common/AppError';
import { User, IUser } from './user.model';
import { signToken } from './token';

const SALT_ROUNDS = 10;
const USER_SEARCH_LIMIT = 20;

const toPublicUser = (user: IUser) => ({
  id: user._id,
  username: user.username,
  email: user.email,
});

const issueToken = (user: IUser) => signToken({ id: String(user._id), username: user.username });

export const register = async (input: { username?: string; email?: string; password?: string }) => {
  const { username, email, password } = input;
  if (!username || !email || !password) {
    throw AppError.badRequest('All fields are required');
  }

  const exists = await User.exists({ $or: [{ email: email.toLowerCase() }, { username }] });
  if (exists) {
    throw AppError.conflict('User already exists');
  }

  const hashedPassword = await hash(password, SALT_ROUNDS);
  const user = await User.create({ username, email, password: hashedPassword });

  return { token: issueToken(user), user: toPublicUser(user) };
};

export const login = async (input: { email?: string; password?: string }) => {
  const { email, password } = input;
  if (!email || !password) {
    throw AppError.badRequest('Email and password required');
  }

  const user = await User.findOne({ email: email.toLowerCase() });
  // Same message for "no such user" and "wrong password", so attackers
  // cannot use the login form to find out which emails are registered.
  const valid = user && (await compare(password, user.password));
  if (!user || !valid) {
    throw AppError.unauthorized('Invalid credentials');
  }

  return { token: issueToken(user), user: toPublicUser(user) };
};

export const getProfile = async (userId: string) => {
  const user = await User.findById(userId).select('-password');
  if (!user) {
    throw AppError.notFound('User not found');
  }
  return user;
};

export const searchUsers = async (currentUserId: string, search?: string) => {
  const filter: Record<string, unknown> = { _id: { $ne: currentUserId } };
  if (search) {
    // Escape regex characters so a search like ".*" or "(a+)+" is treated as
    // plain text, not as a pattern that matches everything or hangs the DB.
    filter.username = { $regex: escapeRegex(search), $options: 'i' };
  }
  return User.find(filter).select('-password').limit(USER_SEARCH_LIMIT);
};

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
