import path from 'path';
import { Worker } from 'worker_threads';
import { logger } from './logger';

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

interface Slot {
  worker: Worker;
  busy: boolean;
}

// A fixed pool of worker threads with a job queue. Starting a thread costs
// ~30 ms and memory, so threads are created once and reused. With N workers,
// at most N jobs run at once; the rest wait in the queue.
export class WorkerPool<Job, Result> {
  private slots: Slot[] = [];
  private queue: { job: Job; pending: Pending }[] = [];
  private pending = new Map<number, Pending & { slot: Slot }>();
  private nextId = 0;

  constructor(
    private readonly file: string,
    size: number,
  ) {
    for (let i = 0; i < size; i++) this.slots.push(this.spawn());
  }

  run(job: Job): Promise<Result> {
    return new Promise((resolve, reject) => {
      this.queue.push({ job, pending: { resolve: resolve as (v: unknown) => void, reject } });
      this.drain();
    });
  }

  async close() {
    await Promise.all(this.slots.map((slot) => slot.worker.terminate()));
  }

  private spawn(): Slot {
    // Workers inherit process.execArgv, so under `node --import tsx` the
    // .ts worker file loads too; in the built app this resolves to .js.
    const worker = new Worker(this.file);
    const slot: Slot = { worker, busy: false };

    worker.on('message', ({ id, result, error }) => {
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      entry.slot.busy = false;
      if (error) entry.reject(new Error(error));
      else entry.resolve(result);
      this.drain();
    });

    // A crashed worker is replaced so the pool keeps its size.
    worker.on('error', (err: Error) => {
      logger.error({ err }, 'Worker crashed, replacing it');
      for (const [id, entry] of this.pending) {
        if (entry.slot === slot) {
          entry.reject(err);
          this.pending.delete(id);
        }
      }
      this.slots = this.slots.map((s) => (s === slot ? this.spawn() : s));
      this.drain();
    });

    worker.unref(); // idle workers must not keep the process alive
    return slot;
  }

  private drain() {
    for (const slot of this.slots) {
      if (slot.busy || this.queue.length === 0) continue;
      const { job, pending } = this.queue.shift()!;
      const id = this.nextId++;
      slot.busy = true;
      this.pending.set(id, { ...pending, slot });
      slot.worker.postMessage({ id, job });
    }
  }
}

export const workerFile = (dir: string, name: string) =>
  path.join(dir, `${name}${path.extname(__filename)}`);
