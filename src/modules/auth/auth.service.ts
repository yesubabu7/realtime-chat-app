import { compare, hash } from 'bcryptjs';
import { AppError } from '../../common/AppError';
import { generateOpaqueToken, sha256 } from '../../common/crypto';
import { sendMail } from '../../common/mailer';
import { env } from '../../config/env';
import { realtime } from '../../socket/emitter';
import { PasswordResetToken } from './passwordResetToken.model';
import * as sessions from './session.service';
import { ClientMeta } from './session.service';
import { revokeAccessToken, revokeAllAccessTokens, signAccessToken, VerifiedToken } from './token';
import { User, IUser } from './user.model';

const SALT_ROUNDS = 10;
const USER_SEARCH_LIMIT = 20;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

export const toPublicUser = (user: IUser) => ({
  id: String(user._id),
  username: user.username,
  email: user.email,
  role: user.role,
});

// Login, register and refresh all end the same way: a new access token for
// the response body and a refresh token for the httpOnly cookie.
const issueTokens = async (user: IUser, meta: ClientMeta) => {
  const accessToken = signAccessToken({
    id: String(user._id),
    username: user.username,
    role: user.role,
  });
  const refresh = await sessions.createSession(String(user._id), meta);
  return { accessToken, refresh, user: toPublicUser(user) };
};

export const register = async (
  input: { username: string; email: string; password: string },
  meta: ClientMeta,
) => {
  const exists = await User.exists({
    $or: [{ email: input.email.toLowerCase() }, { username: input.username }],
  });
  if (exists) {
    throw AppError.conflict('User already exists');
  }

  const user = await User.create({
    username: input.username,
    email: input.email,
    password: await hash(input.password, SALT_ROUNDS),
  });
  return issueTokens(user, meta);
};

export const login = async (input: { email: string; password: string }, meta: ClientMeta) => {
  const user = await User.findOne({ email: input.email.toLowerCase() });
  // Same message for "no such user" and "wrong password", so attackers
  // cannot use the login form to find out which emails are registered.
  const valid = user && (await compare(input.password, user.password));
  if (!user || !valid) {
    throw AppError.unauthorized('Invalid credentials');
  }
  return issueTokens(user, meta);
};

export const refresh = async (refreshToken: string | undefined, meta: ClientMeta) => {
  if (!refreshToken) throw AppError.unauthorized('No session');
  const { user, refresh: next } = await sessions.rotateSession(refreshToken, meta);
  const accessToken = signAccessToken({
    id: String(user._id),
    username: user.username,
    role: user.role,
  });
  return { accessToken, refresh: next, user: toPublicUser(user) };
};

export const logout = async (refreshToken?: string, accessToken?: VerifiedToken) => {
  if (refreshToken) await sessions.revokeSessionByToken(refreshToken);
  if (accessToken) await revokeAccessToken(accessToken);
};

// Ends every session: refresh tokens, access tokens and open sockets.
export const logoutEverywhere = async (userId: string, reason: 'logout_all' | 'password_reset') => {
  await sessions.revokeAllSessions(userId, reason);
  await revokeAllAccessTokens(userId);
  realtime.disconnectUser(userId);
};

export const forgotPassword = async (email: string) => {
  const user = await User.findOne({ email: email.toLowerCase() });
  // Always succeed from the caller's point of view (no account enumeration).
  if (!user) return;

  // Only the newest link should work.
  await PasswordResetToken.deleteMany({ user: user._id });

  const token = generateOpaqueToken();
  await PasswordResetToken.create({
    user: user._id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
  });

  const link = `${env.CLIENT_URL}/reset-password?token=${token}`;
  await sendMail(
    user.email,
    'Reset your password',
    `Hi ${user.username},\n\nReset your password with this link (valid for 30 minutes):\n${link}\n\nIf you did not ask for this, ignore this email.`,
  );
};

export const resetPassword = async (token: string, newPassword: string) => {
  // findOneAndDelete makes the token single-use, even with parallel requests.
  const resetToken = await PasswordResetToken.findOneAndDelete({
    tokenHash: sha256(token),
    expiresAt: { $gt: new Date() },
  });
  if (!resetToken) {
    throw AppError.badRequest('Reset link is invalid or has expired');
  }

  await User.updateOne(
    { _id: resetToken.user },
    { password: await hash(newPassword, SALT_ROUNDS) },
  );
  // Whoever knew the old password may still be logged in somewhere: end it all.
  await logoutEverywhere(String(resetToken.user), 'password_reset');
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
    // Prefix search on the lowercased copy: "^ali" can walk the
    // { usernameLower } index. Special characters are escaped so input like
    // ".*" is plain text, not a pattern.
    filter.usernameLower = { $regex: `^${escapeRegex(search.toLowerCase())}` };
  }
  return User.find(filter)
    .select('username email')
    .sort({ usernameLower: 1 })
    .limit(USER_SEARCH_LIMIT);
};

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
