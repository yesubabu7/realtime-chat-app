import mongoose, { Schema, Document, Types } from 'mongoose';

// One document per refresh token ever issued. Only a SHA-256 hash is stored,
// so a database leak does not hand out working tokens.
//
// `family` groups every token produced by rotating one login session.
// If an already-used token comes back, someone copied it: we revoke the
// whole family, which logs out both the attacker and the real user.
export type RevokeReason =
  'rotated' | 'logout' | 'logout_all' | 'reuse_detected' | 'password_reset';

export interface IRefreshToken extends Document {
  user: Types.ObjectId;
  tokenHash: string;
  family: string;
  expiresAt: Date;
  revokedAt?: Date;
  revokedReason?: RevokeReason;
  userAgent?: string;
  ip?: string;
  sessionStartedAt: Date;
  createdAt: Date;
}

const RefreshTokenSchema = new Schema<IRefreshToken>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    family: { type: String, required: true, index: true },
    // TTL index: MongoDB deletes the document by itself once expiresAt passes.
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    revokedAt: { type: Date },
    revokedReason: { type: String },
    userAgent: { type: String },
    ip: { type: String },
    sessionStartedAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const RefreshToken = mongoose.model<IRefreshToken>('RefreshToken', RefreshTokenSchema);
