import { createClient, RedisClientType } from 'redis';
import { env } from './env';

// Redis stores short-lived state: who is online (keys with a TTL).
export let redisClient: RedisClientType;

export const connectRedis = async () => {
  redisClient = createClient({ url: env.REDIS_URL });
  redisClient.on('error', (err) => console.error('Redis error:', err));
  await redisClient.connect();
  console.log('Redis connected');
};

export const disconnectRedis = async () => {
  if (redisClient?.isOpen) await redisClient.quit();
};
