import { randomBytes } from 'crypto';
import { mkdirSync } from 'fs';
import multer from 'multer';
import { AppError } from '../common/AppError';
import { tempUploadDir } from '../common/storage';
import { env } from '../config/env';
import { isAllowedType } from '../modules/uploads/upload.service';

mkdirSync(tempUploadDir, { recursive: true });

// diskStorage streams the upload straight to a temp file. memoryStorage
// would hold the whole file in RAM: 50 people uploading 10 MB at once
// would add 500 MB to the process.
export const uploadSingle = (field: string) =>
  multer({
    storage: multer.diskStorage({
      destination: tempUploadDir,
      // Never use the client's filename on disk.
      filename: (_req, _file, cb) => cb(null, randomBytes(16).toString('hex')),
    }),
    limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (isAllowedType(file.mimetype)) cb(null, true);
      else cb(AppError.badRequest(`File type ${file.mimetype} is not allowed`));
    },
  }).single(field);
