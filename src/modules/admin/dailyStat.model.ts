import mongoose, { Schema, Document } from 'mongoose';

// Pre-aggregation ("bucket pattern"): instead of counting millions of
// messages when the dashboard loads, keep one small counter document per day
// and increment it as messages are sent. The dashboard then reads ~30 docs.
export interface IDailyStat extends Document {
  date: string; // 'YYYY-MM-DD' (UTC)
  messages: number;
  activeUsers: string[];
}

const DailyStatSchema = new Schema<IDailyStat>({
  date: { type: String, required: true, unique: true },
  messages: { type: Number, default: 0 },
  // Capped in practice by the number of users; fine for a demo app. At large
  // scale you would use a HyperLogLog in Redis to count unique users instead.
  activeUsers: { type: [String], default: [] },
});

export const DailyStat = mongoose.model<IDailyStat>('DailyStat', DailyStatSchema);

const today = () => new Date().toISOString().slice(0, 10);

// Upsert: creates today's document on the first message of the day.
// $inc and $addToSet are atomic, so concurrent messages never lose counts.
export const recordMessageSent = (userId: string) =>
  DailyStat.updateOne(
    { date: today() },
    { $inc: { messages: 1 }, $addToSet: { activeUsers: userId } },
    { upsert: true },
  );
