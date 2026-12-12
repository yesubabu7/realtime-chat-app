import mongoose, { Schema, Document } from 'mongoose';

// Platform-wide role. 'admin' can see the stats dashboard.
// Group roles (owner/admin/member) live on the conversation instead.
export type UserRole = 'user' | 'admin';

export interface IUser extends Document {
  username: string;
  email: string;
  password: string;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    username: { type: String, required: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
  },
  { timestamps: true },
);

export const User = mongoose.model<IUser>('User', UserSchema);
