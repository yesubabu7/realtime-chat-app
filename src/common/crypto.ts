import { createHash, randomBytes } from 'crypto';

// 48 random bytes = 384 bits: impossible to guess, URL-safe to put in a link.
export const generateOpaqueToken = () => randomBytes(48).toString('base64url');

// Tokens are long and random, so a fast hash (no salt, no bcrypt) is enough:
// there is nothing to brute-force, unlike a human-chosen password.
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
