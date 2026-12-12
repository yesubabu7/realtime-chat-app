import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env';

export interface TokenPayload {
  id: string;
  username: string;
}

// Signing and verifying live in one place, shared by HTTP and Socket.io auth.
export const signToken = (payload: TokenPayload) =>
  jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'] });

export const verifyToken = (token: string): TokenPayload => {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (typeof decoded === 'string' || !decoded.id || !decoded.username) {
    throw new Error('Malformed token payload');
  }
  return { id: String(decoded.id), username: String(decoded.username) };
};
