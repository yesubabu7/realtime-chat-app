import { randomUUID } from 'crypto';
import { AppError } from '../../common/AppError';
import { generateOpaqueToken, sha256 } from '../../common/crypto';
import { env } from '../../config/env';
import { RefreshToken, RevokeReason } from './refreshToken.model';
import { User } from './user.model';
import { logger } from '../../common/logger';

// Two tabs can refresh at the same moment with the same cookie. The loser of
// that race sees a just-rotated token; within this window we answer "retry"
// instead of treating it as theft (the browser already has the new cookie).
const ROTATION_GRACE_MS = env.REFRESH_REUSE_GRACE_MS;

export interface ClientMeta {
  userAgent?: string;
  ip?: string;
}

const isActive = { revokedAt: { $exists: false } };

export const createSession = async (
  userId: string,
  meta: ClientMeta,
  family: string = randomUUID(),
  sessionStartedAt: Date = new Date(),
) => {
  const token = generateOpaqueToken();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    user: userId,
    tokenHash: sha256(token),
    family,
    expiresAt,
    userAgent: meta.userAgent?.slice(0, 300),
    ip: meta.ip,
    sessionStartedAt,
  });

  return { token, expiresAt };
};

// Refresh token rotation: every refresh token works exactly once.
export const rotateSession = async (token: string, meta: ClientMeta) => {
  const tokenHash = sha256(token);

  // Atomically claim the token. Two parallel requests cannot both succeed,
  // because only one update can match "not revoked yet".
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, ...isActive, expiresAt: { $gt: new Date() } },
    { revokedAt: new Date(), revokedReason: 'rotated' satisfies RevokeReason },
  );

  if (!claimed) {
    await handleUnusableToken(tokenHash);
    throw AppError.unauthorized('Session expired, please log in again');
  }

  const user = await User.findById(claimed.user);
  if (!user) throw AppError.unauthorized('User no longer exists');

  const next = await createSession(
    String(user._id),
    meta,
    claimed.family,
    claimed.sessionStartedAt,
  );
  return { user, refresh: next };
};

const handleUnusableToken = async (tokenHash: string) => {
  const existing = await RefreshToken.findOne({ tokenHash });
  if (!existing?.revokedAt || existing.revokedReason !== 'rotated') return;

  if (Date.now() - existing.revokedAt.getTime() < ROTATION_GRACE_MS) {
    throw new AppError(409, 'Session refresh already in progress, retry');
  }

  // A rotated token was used again: it was copied. Kill the whole session.
  logger.warn(`Refresh token reuse detected for user ${existing.user}, revoking session`);
  await revokeFamily(existing.family, 'reuse_detected');
};

const revokeFamily = (family: string, reason: RevokeReason) =>
  RefreshToken.updateMany(
    { family, ...isActive },
    { revokedAt: new Date(), revokedReason: reason },
  );

export const revokeSessionByToken = async (token: string) => {
  const found = await RefreshToken.findOne({ tokenHash: sha256(token) });
  if (found) await revokeFamily(found.family, 'logout');
};

export const revokeAllSessions = (userId: string, reason: RevokeReason) =>
  RefreshToken.updateMany(
    { user: userId, ...isActive },
    { revokedAt: new Date(), revokedReason: reason },
  );

// "Where am I logged in?" One entry per login session (token family).
export const listSessions = async (userId: string, currentToken?: string) => {
  const currentHash = currentToken ? sha256(currentToken) : undefined;
  const active = await RefreshToken.find({
    user: userId,
    ...isActive,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  return active.map((session) => ({
    id: session.family,
    userAgent: session.userAgent,
    ip: session.ip,
    startedAt: session.sessionStartedAt,
    lastActiveAt: session.createdAt,
    current: session.tokenHash === currentHash,
  }));
};

export const revokeSessionById = async (userId: string, family: string) => {
  const result = await RefreshToken.updateMany(
    { user: userId, family, ...isActive },
    { revokedAt: new Date(), revokedReason: 'logout' satisfies RevokeReason },
  );
  if (result.modifiedCount === 0) throw AppError.notFound('Session not found');
};
