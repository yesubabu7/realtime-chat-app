import { Socket } from 'socket.io';
import { AppError } from '../common/AppError';
import { TokenPayload } from '../modules/auth/token';
import { logger } from '../common/logger';

export interface AuthSocket extends Socket {
  data: { user: TokenPayload };
}

export type Ack = (response: Record<string, unknown>) => void;

// Socket.io does not catch errors thrown in async handlers (unlike Express 5),
// so every handler goes through this: errors become an { error } ack instead
// of an unhandled promise rejection that could crash the process.
export const safeHandler =
  <Args extends unknown[]>(handler: (...args: Args) => Promise<unknown>) =>
  async (...args: Args) => {
    const last = args[args.length - 1];
    const ack = typeof last === 'function' ? (last as Ack) : undefined;
    try {
      await handler(...args);
    } catch (err) {
      if (!(err instanceof AppError)) logger.error({ err: err }, 'Socket handler error');
      ack?.({ error: err instanceof AppError ? err.message : 'Something went wrong' });
    }
  };
