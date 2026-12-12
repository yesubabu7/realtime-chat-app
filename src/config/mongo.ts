import mongoose from 'mongoose';
import { env } from './env';
import { logger } from '../common/logger';

// MongoDB stores users, conversations and notifications.
export const connectMongoDB = async () => {
  await mongoose.connect(env.MONGODB_URI);
  logger.info('MongoDB connected');
};

export const disconnectMongoDB = async () => {
  await mongoose.disconnect();
};
