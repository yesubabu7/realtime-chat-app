import { createHmac, timingSafeEqual } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import path from 'path';
import { env } from '../config/env';

// File storage behind a small interface. This app ships a local-disk driver;
// an S3 driver would implement the same four functions with PutObject,
// GetObject, DeleteObject and getSignedUrl, and nothing else would change.
export interface StorageDriver {
  saveFromPath(tempPath: string, key: string): Promise<void>;
  absolutePath(key: string): string;
  remove(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

const root = path.resolve(env.UPLOAD_DIR);

// Keys look like "attachments/<conversation>/<random>.png". Reject anything
// that could climb out of the upload folder ("../../etc/passwd").
const safeKey = (key: string) => {
  const resolved = path.resolve(root, key);
  if (!resolved.startsWith(root + path.sep)) throw new Error('Invalid storage key');
  return resolved;
};

export const storage: StorageDriver = {
  async saveFromPath(tempPath, key) {
    const target = safeKey(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    // rename is instant on the same disk: multer already streamed the
    // upload to a temp file, so the file is never held in memory.
    await fs.rename(tempPath, target);
  },
  absolutePath: safeKey,
  async remove(key) {
    await fs.rm(safeKey(key), { force: true });
  },
  async exists(key) {
    return fs
      .access(safeKey(key))
      .then(() => true)
      .catch(() => false);
  },
};

export const tempUploadDir = path.join(root, 'tmp');

export const openReadStream = (key: string) => createReadStream(safeKey(key));

// ---------------------------------------------------------------------------
// Signed URLs: private files are served only with a valid, unexpired signature.
// An <img src> cannot send an Authorization header, so instead the API hands
// out short-lived links:  /files/<key>?expires=<unix>&sig=<hmac>
// Anyone with the link can use it until it expires, same as an S3 presigned URL.
// ---------------------------------------------------------------------------
const signingKey = createHmac('sha256', env.JWT_SECRET).update('file-urls').digest();

const sign = (key: string, expires: number) =>
  createHmac('sha256', signingKey).update(`${key}:${expires}`).digest('base64url');

export const signedUrl = (key: string, ttlSeconds = 60 * 60) => {
  // Round expiry up to the hour so the same file gets the same URL for a
  // while, which lets the browser cache it.
  const expires = Math.ceil((Date.now() / 1000 + ttlSeconds) / 3600) * 3600;
  return `/files/${key}?expires=${expires}&sig=${sign(key, expires)}`;
};

export const verifySignature = (key: string, expires: string, sig: string) => {
  const expiresAt = Number(expires);
  if (!Number.isInteger(expiresAt) || expiresAt < Date.now() / 1000) return false;
  const expected = Buffer.from(sign(key, expiresAt));
  const given = Buffer.from(sig);
  // Constant-time compare: a normal === leaks how many characters matched
  // through response timing.
  return expected.length === given.length && timingSafeEqual(expected, given);
};

// Avatars are public: they appear everywhere and gain nothing from signing.
export const publicUrl = (key: string) => `/files/public/${key}`;
