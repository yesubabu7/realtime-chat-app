// Gives a user the platform 'admin' role (access to /admin/stats).
//
//   npx tsx src/scripts/make-admin.ts someone@example.com
import mongoose from 'mongoose';
import { connectMongoDB } from '../config/mongo';
import { User } from '../modules/auth/user.model';

const run = async () => {
  const email = process.argv[2]?.toLowerCase();
  if (!email) {
    console.error('Usage: make-admin <email>');
    process.exit(1);
  }
  await connectMongoDB();
  const user = await User.findOneAndUpdate({ email }, { role: 'admin' }, { new: true });
  console.log(
    user
      ? `${user.username} is now an admin (log in again to get a new token)`
      : 'No user with that email',
  );
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
