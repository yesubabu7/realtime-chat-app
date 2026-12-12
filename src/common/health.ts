import mongoose from 'mongoose';
import { cassandraClient } from '../config/cassandra';
import { rabbitChannel } from '../config/rabbitmq';
import { redisClient } from '../config/redis';

const TIMEOUT_MS = 2000;

const withTimeout = <T>(promise: Promise<T>) =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)),
  ]);

const checks: Record<string, () => Promise<unknown>> = {
  mongo: () => mongoose.connection.db!.admin().ping(),
  redis: () => redisClient.ping(),
  cassandra: () => cassandraClient.execute('SELECT release_version FROM system.local'),
  rabbitmq: async () => {
    if (!rabbitChannel) throw new Error('no channel');
    await rabbitChannel.checkExchange('notifications');
  },
};

// Readiness = "can this instance serve traffic right now?". A load balancer
// or Kubernetes stops sending requests to an instance that answers 503 here.
// (Liveness, /health, only says the process is up.)
export const checkReadiness = async () => {
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, check]) => {
      try {
        await withTimeout(check());
        return [name, 'up'] as const;
      } catch {
        return [name, 'down'] as const;
      }
    }),
  );
  const services = Object.fromEntries(entries);
  const ready = entries.every(([, status]) => status === 'up');
  return { ready, services };
};
