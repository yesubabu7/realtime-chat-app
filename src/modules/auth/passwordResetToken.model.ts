import mongoose, { Schema, Document, Types } from 'mongoose';

// Single-use password reset token, stored hashed like refresh tokens.
export interface IPasswordResetToken extends Document {
  user: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
}

const PasswordResetTokenSchema = new Schema<IPasswordResetToken>({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  // TTL index removes expired tokens automatically, no cleanup job needed.
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
});

export const PasswordResetToken = mongoose.model<IPasswordResetToken>(
  'PasswordResetToken',
  PasswordResetTokenSchema,
);
