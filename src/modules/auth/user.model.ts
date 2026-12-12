import mongoose, { Schema, Document } from 'mongoose';

// Platform-wide role. 'admin' can see the stats dashboard.
// Group roles (owner/admin/member) live on the conversation instead.
export type UserRole = 'user' | 'admin';

export interface IUser extends Document {
  username: string;
  email: string;
  password: string;
  role: UserRole;
  usernameLower: string;
  bio?: string;
  avatarKey?: string;
  lastSeenAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    username: { type: String, required: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    // Lowercased copy of username for search. A case-insensitive regex
    // (/ali/i) cannot use an index and scans every user; an anchored prefix
    // on a lowercased field (/^ali/) walks the index instead.
    usernameLower: { type: String, index: true },
    bio: { type: String, trim: true, maxlength: 200 },
    avatarKey: { type: String },
    lastSeenAt: { type: Date },
  },
  { timestamps: true },
);

UserSchema.pre('save', function () {
  if (this.isModified('username')) this.usernameLower = this.username.toLowerCase();
});

export const User = mongoose.model<IUser>('User', UserSchema);
