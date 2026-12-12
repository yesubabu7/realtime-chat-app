import { parentPort } from 'worker_threads';
import sharp from 'sharp';

// Runs in a worker thread. Resizing images is CPU work: done on the main
// thread it would block the event loop, and every chat message and HTTP
// request on this server would wait until the resize finished.

export interface ImageJob {
  input: string;
  output: string;
  size: number;
  // 'cover' crops to a square (avatars), 'inside' keeps the aspect ratio.
  fit: 'cover' | 'inside';
}

export interface ImageResult {
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
}

parentPort!.on('message', async ({ id, job }: { id: number; job: ImageJob }) => {
  try {
    // limitInputPixels guards against "decompression bombs": a tiny file
    // that claims to be a 50,000 x 50,000 image and eats all memory.
    const image = sharp(job.input, { limitInputPixels: 40_000_000 }).rotate();
    const meta = await image.metadata();
    const info = await image
      .resize(job.size, job.size, { fit: job.fit, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(job.output);

    const result: ImageResult = {
      width: info.width,
      height: info.height,
      originalWidth: meta.width ?? info.width,
      originalHeight: meta.height ?? info.height,
    };
    parentPort!.postMessage({ id, result });
  } catch (err) {
    parentPort!.postMessage({ id, error: (err as Error).message });
  }
});
