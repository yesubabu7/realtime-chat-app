import { env } from './config/env';
import { startServer } from './bootstrap';
import { logger } from './common/logger';

const SHUTDOWN_TIMEOUT_MS = 10_000;

const main = async () => {
  const { stop } = await startServer(env.PORT);
  logger.info(`Server running on http://localhost:${env.PORT} (${env.NODE_ENV})`);

  // Graceful shutdown: on Ctrl+C or a container stop (SIGTERM), stop taking
  // new work, let in-flight requests finish, then close connections cleanly.
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down...`);

    // Do not hang forever if something refuses to close.
    setTimeout(() => {
      logger.error('Shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();

    try {
      await stop();
      logger.info('Shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
};

// Last-resort logging for bugs that escaped every handler.
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});

main().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  process.exit(1);
});
