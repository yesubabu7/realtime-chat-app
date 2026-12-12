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
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    senderName: { type: String, required: true },
    type: { type: String, enum: ['message', 'group_invite', 'group_added'], required: true },
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    text: { type: String, required: true },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const Notification = mongoose.model<INotification>('Notification', NotificationSchema);
