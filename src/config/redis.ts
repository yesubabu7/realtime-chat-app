import { createClient, RedisClientType } from 'redis';
import { env } from './env';
import { logger } from '../common/logger';

// Redis stores short-lived state: who is online (keys with a TTL).
export let redisClient: RedisClientType;

export const connectRedis = async () => {
  redisClient = createClient({ url: env.REDIS_URL });
  redisClient.on('error', (err) => logger.error({ err: err }, 'Redis error'));
  await redisClient.connect();
  logger.info('Redis connected');
};

export const disconnectRedis = async () => {
  if (redisClient?.isOpen) await redisClient.quit();
};
