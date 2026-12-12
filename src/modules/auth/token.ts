import { randomUUID } from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env';
import { redisClient } from '../../config/redis';
import { UserRole } from './user.model';

export interface TokenPayload {
  id: string;
  username: string;
  role: UserRole;
}

export interface VerifiedToken extends TokenPayload {
  jti: string;
  iat: number;
  exp: number;
}

// Access tokens are stateless JWTs, so on their own they cannot be "logged out".
// Two small Redis keys add revocation without a DB lookup per request:
//   revoked:jti:<id>      one specific token (logout), expires with the token
//   revoked:user:<id>     every token issued before this time (logout all, password reset)
const jtiKey = (jti: string) => `revoked:jti:${jti}`;
const userKey = (userId: string) => `revoked:user:${userId}`;

// `iatMs`: the standard `iat` claim has 1-second precision, which is not enough
// to tell "issued just before logout-all" from "issued just after it".
export const signAccessToken = (payload: TokenPayload) =>
  jwt.sign({ ...payload, iatMs: Date.now() }, env.JWT_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL as SignOptions['expiresIn'],
    jwtid: randomUUID(),
  });

// Throws if the token is invalid, expired or revoked.
export const verifyAccessToken = async (token: string): Promise<VerifiedToken> => {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (typeof decoded === 'string' || !decoded.id || !decoded.jti || !decoded.iat || !decoded.exp) {
    throw new Error('Malformed token payload');
  }

  const [revokedJti, revokedBefore] = await redisClient.mGet([
    jtiKey(decoded.jti),
    userKey(String(decoded.id)),
  ]);
  const issuedAtMs = typeof decoded.iatMs === 'number' ? decoded.iatMs : decoded.iat * 1000;
  if (revokedJti || (revokedBefore && issuedAtMs <= Number(revokedBefore))) {
    throw new Error('Token revoked');
  }

  return {
    id: String(decoded.id),
    username: String(decoded.username),
    role: decoded.role === 'admin' ? 'admin' : 'user',
    jti: decoded.jti,
    iat: decoded.iat,
    exp: decoded.exp,
  };
};

export const revokeAccessToken = async (token: VerifiedToken) => {
  const secondsLeft = token.exp - Math.floor(Date.now() / 1000);
  if (secondsLeft > 0) {
    await redisClient.set(jtiKey(token.jti), '1', { EX: secondsLeft });
  }
};

// Invalidates every access token the user currently holds. The key only needs
// to live as long as the longest access token could.
export const revokeAllAccessTokens = async (userId: string) => {
  const maxTtlSeconds = 24 * 60 * 60;
  await redisClient.set(userKey(userId), String(Date.now()), {
    EX: maxTtlSeconds,
  });
};
