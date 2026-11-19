import mongoose from 'mongoose';
import { Client } from 'cassandra-driver';
import { createClient, RedisClientType } from 'redis';
import amqp, { Connection, Channel } from 'amqplib';

// MongoDB connection (users, conversations)
export const connectMongoDB = async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/chatapp';
  await mongoose.connect(uri);
  console.log('MongoDB connected');
};

// Cassandra connection (messages)
export const cassandraClient = new Client({
  contactPoints: (process.env.CASSANDRA_CONTACT_POINTS || 'localhost').split(','),
  localDataCenter: process.env.CASSANDRA_DATACENTER || 'datacenter1',
  keyspace: process.env.CASSANDRA_KEYSPACE || 'chatapp',
});

export const connectCassandra = async () => {
  await cassandraClient.connect();
  console.log('Cassandra connected');
};

export const initCassandraSchema = async () => {
  const tempClient = new Client({
    contactPoints: (process.env.CASSANDRA_CONTACT_POINTS || 'localhost').split(','),
    localDataCenter: process.env.CASSANDRA_DATACENTER || 'datacenter1',
  });
  await tempClient.connect();

  const keyspace = process.env.CASSANDRA_KEYSPACE || 'chatapp';
  await tempClient.execute(`
    CREATE KEYSPACE IF NOT EXISTS ${keyspace}
    WITH replication = { 'class': 'SimpleStrategy', 'replication_factor': 1 }
  `);

  await tempClient.execute(`USE ${keyspace}`);

  await tempClient.execute(`
    CREATE TABLE IF NOT EXISTS messages (
      conversation_id text,
      message_id timeuuid,
      sender_id text,
      sender_name text,
      text text,
      created_at timestamp,
      PRIMARY KEY (conversation_id, message_id)
    ) WITH CLUSTERING ORDER BY (message_id DESC)
  `);

  await tempClient.shutdown();
  console.log('Cassandra schema initialized');
};

// Redis connection (online status, typing)
export let redisClient: RedisClientType;

export const connectRedis = async () => {
  redisClient = createClient({
    url: process.env.REDIS_URL || 'redis://localhost:6379',
  });
  redisClient.on('error', (err) => console.error('Redis error:', err));
  await redisClient.connect();
  console.log('Redis connected');
};

// RabbitMQ connection (notifications)
export let rabbitChannel: Channel;

export const connectRabbitMQ = async () => {
  const url = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
  const connection = await amqp.connect(url);
  rabbitChannel = await connection.createChannel();

  await rabbitChannel.assertExchange('notifications', 'direct', { durable: true });
  await rabbitChannel.assertQueue('notification_queue', { durable: true });
  await rabbitChannel.bindQueue('notification_queue', 'notifications', 'notify');

  console.log('RabbitMQ connected');
};
