// Shows what the indexes buy us, with real numbers from explain().
// Seeds throw-away data, runs each hot query with and without its index,
// prints the plans, then deletes the seeded data.
//
//   npx tsx src/scripts/explain-queries.ts
import mongoose, { Types } from 'mongoose';
import { connectMongoDB } from '../config/mongo';
import { User } from '../modules/auth/user.model';
import { Notification } from '../modules/notifications/notification.model';

const NOTIFICATIONS = 50_000;
const USERS = 20_000;
const SEED_PREFIX = 'zzexplain';

interface Stats {
  stage: string;
  docsExamined: number;
  keysExamined: number;
  ms: number;
  returned: number;
}

// Walks the winning plan down to its leaf stage (COLLSCAN or IXSCAN).
const leafStage = (plan: Record<string, unknown>): string => {
  const child = (plan.inputStage ?? (plan.inputStages as unknown[])?.[0]) as
    Record<string, unknown> | undefined;
  return child ? leafStage(child) : String(plan.stage);
};

const summarize = (explain: Record<string, any>): Stats => ({
  stage: leafStage(explain.queryPlanner.winningPlan.queryPlan ?? explain.queryPlanner.winningPlan),
  docsExamined: explain.executionStats.totalDocsExamined,
  keysExamined: explain.executionStats.totalKeysExamined,
  ms: explain.executionStats.executionTimeMillis,
  returned: explain.executionStats.nReturned,
});

const compare = (
  title: string,
  before: Stats,
  after: Stats,
  labels: [string, string] = ['without index', 'with index'],
) => {
  console.log(`\n${title}`);
  console.table({ [labels[0]]: before, [labels[1]]: after });
};

const run = async () => {
  await connectMongoDB();
  await Promise.all([User.syncIndexes(), Notification.syncIndexes()]);

  const recipient = new Types.ObjectId();
  const sender = new Types.ObjectId();
  const conversations = Array.from({ length: 100 }, () => new Types.ObjectId());

  console.log(`Seeding ${NOTIFICATIONS} notifications and ${USERS} users...`);
  // Spread over many recipients so the target user is a small slice of the
  // collection, like in a real app.
  const otherRecipients = Array.from({ length: 50 }, () => new Types.ObjectId());
  const notifications = Array.from({ length: NOTIFICATIONS }, (_, i) => ({
    recipient: i % 10 === 0 ? recipient : otherRecipients[i % 50],
    sender,
    senderName: SEED_PREFIX,
    type: 'message',
    conversationId: conversations[i % 100],
    text: 'seed',
    read: i % 3 === 0,
    createdAt: new Date(Date.now() - i * 1000),
  }));
  await Notification.collection.insertMany(notifications);

  const users = Array.from({ length: USERS }, (_, i) => {
    const username = `${SEED_PREFIX}_${i.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    return {
      username,
      usernameLower: username.toLowerCase(),
      email: `${username}@seed.local`,
      password: 'x',
      role: 'user',
    };
  });
  await User.collection.insertMany(users);

  try {
    // 1. Unread badge count
    const unread = { recipient, read: false };
    compare(
      '1. Unread count  { recipient, read: false }',
      summarize(
        (await Notification.find(unread).hint({ $natural: 1 }).explain('executionStats')) as any,
      ),
      summarize((await Notification.find(unread).explain('executionStats')) as any),
    );

    // 2. Notification list, newest first
    const list = () => Notification.find({ recipient }).sort({ createdAt: -1 }).limit(50);
    compare(
      '2. Latest 50 notifications  { recipient } sort createdAt desc',
      summarize((await list().hint({ $natural: 1 }).explain('executionStats')) as any),
      summarize((await list().explain('executionStats')) as any),
    );

    // 3. User search
    const term = `${SEED_PREFIX}_a`;
    compare(
      `3. User search "${term}"  case-insensitive regex vs prefix on usernameLower`,
      summarize(
        (await User.find({ username: { $regex: term, $options: 'i' } })
          .limit(20)
          .explain('executionStats')) as any,
      ),
      summarize(
        (await User.find({ usernameLower: { $regex: `^${term}` } })
          .limit(20)
          .explain('executionStats')) as any,
      ),
      // A /i regex can still walk an index, but must check every key in it.
      ['regex /term/i', 'prefix ^term'],
    );
  } finally {
    await Notification.deleteMany({ senderName: SEED_PREFIX });
    await User.deleteMany({ username: { $regex: `^${SEED_PREFIX}_` } });
    console.log('\nSeed data removed.');
    await mongoose.disconnect();
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
