import { env } from './config/env';
import http from 'http';
import type { AddressInfo } from 'net';
import { createApp } from './app';
import { logger } from './common/logger';
import { connectCassandra, disconnectCassandra, initCassandraSchema } from './config/cassandra';
import { connectMongoDB, disconnectMongoDB } from './config/mongo';
import { connectRabbitMQ, disconnectRabbitMQ } from './config/rabbitmq';
import { connectRedis, disconnectRedis } from './config/redis';
import { startNotificationConsumer } from './modules/notifications/notification.consumer';
import { closeImageWorkers } from './modules/uploads/upload.service';
import { initSocket } from './socket';

// Starts everything and returns a handle to stop it. server.ts uses it for
// the real process; integration tests use it to run the real app in-process
// on a random port (port 0).
export const startServer = async (port: number) => {
  await connectMongoDB();
  await initCassandraSchema();
  await connectCassandra();
  await connectRedis();
  await connectRabbitMQ();

  const server = http.createServer(createApp());
  server.keepAliveTimeout = env.KEEP_ALIVE_TIMEOUT_MS;
  // headersTimeout must be above keepAliveTimeout (a long-standing Node gotcha).
  server.headersTimeout = env.KEEP_ALIVE_TIMEOUT_MS + 1_000;
  const { io, closeAdapter } = await initSocket(server);
  await startNotificationConsumer(io);

  await new Promise<void>((resolve) => server.listen(port, resolve));
  const actualPort = (server.address() as AddressInfo).port;

  // Closing order: stop accepting work first, then the things it depends on.
  const stop = async () => {
    await new Promise<void>((resolve) => io.close(() => resolve())); // also closes the HTTP server
    await closeAdapter();
    await closeImageWorkers();
    await disconnectRabbitMQ();
    await disconnectRedis();
    await disconnectCassandra();
    await disconnectMongoDB();
  };

  logger.info(`Server listening on port ${actualPort}`);
  return { port: actualPort, stop };
};
