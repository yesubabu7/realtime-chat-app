// Makes the database indexes match the schemas: creates missing ones and
// drops ones no longer declared. In production, run this as a deploy step
// rather than letting every app instance build indexes on startup.
//
//   npx tsx src/scripts/sync-indexes.ts
import mongoose from 'mongoose';
import { connectMongoDB } from '../config/mongo';
import '../modules/admin/dailyStat.model';
import '../modules/auth/passwordResetToken.model';
import '../modules/auth/refreshToken.model';
import '../modules/auth/user.model';
import '../modules/conversations/conversation.model';
import '../modules/notifications/notification.model';

const run = async () => {
  await connectMongoDB();
  for (const model of Object.values(mongoose.models)) {
    const dropped = await model.syncIndexes();
    const indexes = await model.listIndexes();
    console.log(
      `${model.modelName}: ${indexes.map((i) => JSON.stringify(i.key)).join(', ')}` +
        (dropped.length ? `  (dropped: ${dropped.join(', ')})` : ''),
    );
  }
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
