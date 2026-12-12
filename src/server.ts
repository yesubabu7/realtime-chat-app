import { env } from './config/env';
import http from 'http';
import { createApp } from './app';
import { connectMongoDB, disconnectMongoDB } from './config/mongo';
import { connectCassandra, disconnectCassandra, initCassandraSchema } from './config/cassandra';
import { connectRedis, disconnectRedis } from './config/redis';
import { connectRabbitMQ, disconnectRabbitMQ } from './config/rabbitmq';
import { initSocket } from './socket';
import { startNotificationConsumer } from './modules/notifications/notification.consumer';

const SHUTDOWN_TIMEOUT_MS = 10_000;

const start = async () => {
  await connectMongoDB();
  await initCassandraSchema();
  await connectCassandra();
  await connectRedis();
  await connectRabbitMQ();

  const server = http.createServer(createApp());
  const io = initSocket(server);
  await startNotificationConsumer(io);

  server.listen(env.PORT, () => {
    console.log(`Server running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  // Graceful shutdown: on Ctrl+C or a container stop (SIGTERM), stop taking
  // new work, let in-flight requests finish, then close connections cleanly.
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down...`);

    // Do not hang forever if something refuses to close.
    setTimeout(() => {
      console.error('Shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();

    try {
      await new Promise<void>((resolve) => io.close(() => resolve())); // also closes the HTTP server
      await disconnectRabbitMQ();
      await disconnectRedis();
      await disconnectCassandra();
      await disconnectMongoDB();
      console.log('Shutdown complete');
      process.exit(0);
    } catch (err) {
      console.error('Error during shutdown:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
};

// Last-resort logging for bugs that escaped every handler.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
