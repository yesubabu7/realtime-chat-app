// Fills `usernameLower` for users created before the field existed.
// Safe to run more than once.
//
//   npx tsx src/scripts/backfill-username-lower.ts
import mongoose from 'mongoose';
import { connectMongoDB } from '../config/mongo';

const run = async () => {
  await connectMongoDB();
  const users = mongoose.connection.collection('users');
  // Update with an aggregation pipeline: compute the new field from an
  // existing one inside the database, no need to load users into Node.
  const result = await users.updateMany({ usernameLower: { $exists: false } }, [
    { $set: { usernameLower: { $toLower: '$username' } } },
  ]);
  console.log(`Backfilled ${result.modifiedCount} user(s)`);
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
