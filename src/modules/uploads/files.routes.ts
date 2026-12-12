import { Request, Response, Router } from 'express';
import path from 'path';
import { AppError } from '../../common/AppError';
import { openReadStream, storage, verifySignature } from '../../common/storage';

const router = Router();

const CONTENT_TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
};

const streamFile = async (key: string, res: Response, cacheSeconds: number) => {
  if (!(await storage.exists(key))) throw AppError.notFound('File not found');
  const type = CONTENT_TYPES[path.extname(key).toLowerCase()] ?? 'application/octet-stream';

  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', `private, max-age=${cacheSeconds}`);
  // Helmet blocks cross-origin use of resources by default; the React app on
  // another port must be allowed to show these images.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  // Non-images download instead of rendering in the browser (an uploaded
  // HTML or SVG file shown inline could run scripts on our origin).
  if (!type.startsWith('image/')) res.setHeader('Content-Disposition', 'attachment');

  // Stream from disk in chunks: memory use stays flat whatever the file size,
  // and pipeline-style piping handles backpressure for slow clients.
  const stream = openReadStream(key);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
};

// Express 5 wildcard params arrive as an array of path segments.
const keyFrom = (req: Request) => (req.params as unknown as { key: string[] }).key.join('/');

// Public files (avatars): no signature.
const servePublic = async (req: Request, res: Response) => {
  const key = keyFrom(req);
  if (!key.startsWith('avatars/')) throw AppError.notFound('File not found');
  await streamFile(key, res, 24 * 60 * 60);
};

// Private files: valid only with an unexpired signature from the API.
const serveSigned = async (req: Request, res: Response) => {
  const key = keyFrom(req);
  const { expires, sig } = req.query as { expires?: string; sig?: string };
  if (!expires || !sig || !verifySignature(key, expires, sig)) {
    throw AppError.forbidden('Link is invalid or has expired');
  }
  await streamFile(key, res, 60 * 60);
};

router.get('/public/*key', servePublic);
router.get('/*key', serveSigned);

export default router;
