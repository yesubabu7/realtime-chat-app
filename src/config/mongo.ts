import mongoose from 'mongoose';
import { env } from './env';

// MongoDB stores users, conversations and notifications.
export const connectMongoDB = async () => {
  await mongoose.connect(env.MONGODB_URI);
  console.log('MongoDB connected');
};

export const disconnectMongoDB = async () => {
  await mongoose.disconnect();
};
