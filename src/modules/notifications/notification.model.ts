import mongoose, { Schema, Document } from 'mongoose';

export type NotificationType = 'message' | 'group_invite' | 'group_added';

export interface INotification extends Document {
  recipient: mongoose.Types.ObjectId;
  sender: mongoose.Types.ObjectId;
  senderName: string;
  type: NotificationType;
  conversationId: mongoose.Types.ObjectId;
  text: string;
  read: boolean;
  createdAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    senderName: { type: String, required: true },
    type: { type: String, enum: ['message', 'group_invite', 'group_added'], required: true },
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    text: { type: String, required: true },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// Compound indexes follow the ESR rule: Equality fields first, then Sort,
// then Range. One index per query shape:
//   list (newest first):   { recipient } sorted by createdAt desc
NotificationSchema.index({ recipient: 1, createdAt: -1 });
//   unread badge count:    { recipient, read: false }
NotificationSchema.index({ recipient: 1, read: 1 });
//   per-conversation unread count + "mark conversation read"
NotificationSchema.index({ recipient: 1, conversationId: 1, read: 1 });
// Read notifications are deleted after 30 days. A partial TTL index only
// applies to documents matching the filter, so unread ones are kept.
NotificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 30 * 24 * 60 * 60, partialFilterExpression: { read: true } },
);

export const Notification = mongoose.model<INotification>('Notification', NotificationSchema);
