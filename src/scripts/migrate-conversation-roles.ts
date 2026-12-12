// One-off data migration: the old schema had a single `admin` field.
// The new schema has `owner` plus an `admins` list. Safe to run more than once.
//
//   npx tsx src/scripts/migrate-conversation-roles.ts
import mongoose from 'mongoose';
import { connectMongoDB } from '../config/mongo';

const run = async () => {
  await connectMongoDB();
  const conversations = mongoose.connection.collection('conversations');

  // An update with an aggregation pipeline can copy one field into another.
  const result = await conversations.updateMany({ admin: { $exists: true } }, [
    { $set: { owner: '$admin', admins: [] } },
    { $unset: 'admin' },
  ]);

  console.log(`Migrated ${result.modifiedCount} conversation(s)`);
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
