import './setup-env';
import { rm } from 'fs/promises';
import mongoose from 'mongoose';
import { Client } from 'cassandra-driver';
import { createClient } from 'redis';
import 'dotenv/config';

// Once before the integration run: start from empty test databases.
// Refuses to run against anything that doesn't look like a test database.
export default async function globalSetup() {
  const mongoUri = process.env.MONGODB_URI!;
  const keyspace = process.env.CASSANDRA_KEYSPACE!;
  if (!/_test\b/.test(mongoUri) || !keyspace.endsWith('_test')) {
    throw new Error(`Refusing to wipe non-test databases (${mongoUri}, ${keyspace})`);
  }

  const conn = await mongoose.createConnection(mongoUri).asPromise();
  await conn.dropDatabase();
  await conn.close();

  const redis = createClient({ url: process.env.REDIS_URL });
  await redis.connect();
  await redis.flushDb(); // only the selected logical database
  await redis.quit();

  const cassandra = new Client({
    contactPoints: (process.env.CASSANDRA_CONTACT_POINTS ?? 'localhost').split(','),
    localDataCenter: process.env.CASSANDRA_DATACENTER ?? 'datacenter1',
  });
  await cassandra.connect();
  await cassandra.execute(`DROP KEYSPACE IF EXISTS ${keyspace}`);
  await cassandra.shutdown();

  await rm(process.env.UPLOAD_DIR!, { recursive: true, force: true });
}
