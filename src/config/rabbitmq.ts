import amqp, { ChannelModel, Channel } from 'amqplib';
import { env } from './env';
import { logger } from '../common/logger';

export const NOTIFICATION_EXCHANGE = `${env.CHANNEL_PREFIX}notifications`;
export const NOTIFICATION_QUEUE = `${env.CHANNEL_PREFIX}notification_queue`;
export const NOTIFICATION_ROUTING_KEY = 'notify';

// RabbitMQ decouples sending a message from creating notifications:
// the socket handler publishes and returns, a consumer does the slower work.
let connection: ChannelModel;
export let rabbitChannel: Channel;

export const connectRabbitMQ = async () => {
  connection = await amqp.connect(env.RABBITMQ_URL);
  rabbitChannel = await connection.createChannel();

  await rabbitChannel.assertExchange(NOTIFICATION_EXCHANGE, 'direct', { durable: true });
  await rabbitChannel.assertQueue(NOTIFICATION_QUEUE, { durable: true });
  await rabbitChannel.bindQueue(
    NOTIFICATION_QUEUE,
    NOTIFICATION_EXCHANGE,
    NOTIFICATION_ROUTING_KEY,
  );

  logger.info('RabbitMQ connected');
};

export const disconnectRabbitMQ = async () => {
  await rabbitChannel?.close();
  await connection?.close();
};
