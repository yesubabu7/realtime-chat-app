import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { AppError } from '../../common/AppError';
import { publicUrl, signedUrl, storage } from '../../common/storage';
import { WorkerPool, workerFile } from '../../common/workerPool';
import { env } from '../../config/env';
import { logger } from '../../common/logger';
import type { ImageJob, ImageResult } from '../../workers/image.worker';
import { User } from '../auth/user.model';
import { getConversationForMember } from '../conversations/conversation.service';
import { Attachment, IUpload, Upload } from './upload.model';

// Allow-list, never a block-list. The browser-supplied mimetype can lie, so
// images are also checked by actually decoding them (sharp fails on non-images).
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const FILE_TYPES = new Set([...IMAGE_TYPES, 'application/pdf', 'text/plain', 'application/zip']);

export const isAllowedType = (mimeType: string) => FILE_TYPES.has(mimeType);

let imagePool: WorkerPool<ImageJob, ImageResult> | undefined;
const images = () =>
  (imagePool ??= new WorkerPool<ImageJob, ImageResult>(
    workerFile(path.join(__dirname, '../../workers'), 'image.worker'),
    env.IMAGE_WORKERS,
  ));

export const closeImageWorkers = () => imagePool?.close();

const randomName = () => randomBytes(16).toString('hex');

// Run an image job; any failure means the bytes were not a usable image.
const processImage = async (job: ImageJob) => {
  await fs.mkdir(path.dirname(job.output), { recursive: true });
  try {
    return await images().run(job);
  } catch (err) {
    logger.debug({ err }, 'Image processing failed');
    throw AppError.badRequest('File is not a valid image');
  }
};

export const toAttachment = (upload: IUpload): Attachment => ({
  uploadId: String(upload._id),
  url: signedUrl(upload.key),
  thumbnailUrl: upload.thumbnailKey ? signedUrl(upload.thumbnailKey) : undefined,
  name: upload.originalName,
  mimeType: upload.mimeType,
  size: upload.size,
  width: upload.width,
  height: upload.height,
});

export const saveAttachment = async (
  userId: string,
  conversationId: string,
  file: Express.Multer.File,
) => {
  try {
    await getConversationForMember(conversationId, userId);

    const ext = path
      .extname(file.originalname)
      .toLowerCase()
      .replace(/[^.\w]/g, '')
      .slice(0, 10);
    const base = `attachments/${conversationId}/${randomName()}`;
    const key = `${base}${ext}`;

    let thumbnailKey: string | undefined;
    let dims: { width?: number; height?: number } = {};

    if (IMAGE_TYPES.has(file.mimetype)) {
      thumbnailKey = `${base}_thumb.webp`;
      const result = await processImage({
        input: file.path,
        output: storage.absolutePath(thumbnailKey),
        size: 400,
        fit: 'inside',
      });
      dims = { width: result.originalWidth, height: result.originalHeight };
    }

    await storage.saveFromPath(file.path, key);

    const upload = await Upload.create({
      owner: userId,
      conversationId,
      key,
      thumbnailKey,
      originalName: file.originalname.slice(0, 200),
      mimeType: file.mimetype,
      size: file.size,
      ...dims,
    });
    return toAttachment(upload);
  } finally {
    // Whatever happened, never leave the temp file behind.
    await fs.rm(file.path, { force: true });
  }
};

// Called when a message references an upload: only the uploader, only in
// the conversation it was uploaded to, and only once.
export const claimUpload = async (
  uploadId: string,
  userId: string,
  conversationId: string,
  messageId: string,
) => {
  const upload = await Upload.findOneAndUpdate(
    { _id: uploadId, owner: userId, conversationId, messageId: { $exists: false } },
    { messageId },
    { new: true },
  );
  if (!upload) throw AppError.badRequest('Attachment not found or already used');
  return upload;
};

export const findUploads = (ids: string[]) =>
  ids.length ? Upload.find({ _id: { $in: ids } }) : Promise.resolve([]);

export const saveAvatar = async (userId: string, file: Express.Multer.File) => {
  try {
    if (!IMAGE_TYPES.has(file.mimetype)) throw AppError.badRequest('Avatar must be an image');
    const key = `avatars/${userId}-${randomName()}.webp`;
    await processImage({
      input: file.path,
      output: storage.absolutePath(key),
      size: 256,
      fit: 'cover',
    });

    const previous = await User.findByIdAndUpdate(userId, { avatarKey: key });
    if (previous?.avatarKey) await storage.remove(previous.avatarKey);
    return publicUrl(key);
  } finally {
    await fs.rm(file.path, { force: true });
  }
};
