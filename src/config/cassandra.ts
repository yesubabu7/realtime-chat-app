import { Client } from 'cassandra-driver';
import { env } from './env';
import { logger } from '../common/logger';

// Cassandra stores chat messages: a high-volume, append-mostly workload
// that is always read by conversation, newest first.
export const cassandraClient = new Client({
  contactPoints: env.CASSANDRA_CONTACT_POINTS,
  localDataCenter: env.CASSANDRA_DATACENTER,
  keyspace: env.CASSANDRA_KEYSPACE,
});

// Creates the keyspace and tables if they do not exist yet. Uses a temporary
// client without a keyspace, because the keyspace may not exist on first run.
export const initCassandraSchema = async () => {
  const tempClient = new Client({
    contactPoints: env.CASSANDRA_CONTACT_POINTS,
    localDataCenter: env.CASSANDRA_DATACENTER,
  });
  await tempClient.connect();

  const keyspace = env.CASSANDRA_KEYSPACE;
  await tempClient.execute(`
    CREATE KEYSPACE IF NOT EXISTS ${keyspace}
    WITH replication = { 'class': 'SimpleStrategy', 'replication_factor': 1 }
  `);

  await tempClient.execute(`
    CREATE TABLE IF NOT EXISTS ${keyspace}.messages (
      conversation_id text,
      message_id timeuuid,
      sender_id text,
      sender_name text,
      text text,
      created_at timestamp,
      PRIMARY KEY (conversation_id, message_id)
    ) WITH CLUSTERING ORDER BY (message_id DESC)
  `);

  // Schema migration: columns added after the first release. Cassandra has
  // no "ADD COLUMN IF NOT EXISTS", so each ALTER ignores "already exists".
  const newColumns: [string, string][] = [
    ['edited_at', 'timestamp'],
    ['deleted', 'boolean'],
    ['reply_to_id', 'timeuuid'],
    ['reply_to_sender', 'text'],
    ['reply_to_text', 'text'],
    // userId -> emoji. One reaction per user; each map entry can be set or
    // removed on its own, so two people reacting at once never overwrite each other.
    ['reactions', 'map<text, text>'],
    ['attachment_id', 'text'],
  ];
  for (const [name, type] of newColumns) {
    try {
      await tempClient.execute(`ALTER TABLE ${keyspace}.messages ADD ${name} ${type}`);
    } catch (err) {
      if (!/already exist|conflicts with an existing column/i.test((err as Error).message))
        throw err;
    }
  }

  await tempClient.shutdown();
  logger.info('Cassandra schema initialized');
};

export const connectCassandra = async () => {
  await cassandraClient.connect();
  logger.info('Cassandra connected');
};

export const disconnectCassandra = async () => {
  await cassandraClient.shutdown();
};
