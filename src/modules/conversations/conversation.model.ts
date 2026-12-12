import mongoose, { Schema, Document, Types } from 'mongoose';

// Group roles, highest first:
//   owner  - one per group; everything, including promoting admins and deleting the group
//   admin  - add/remove regular members, rename the group
//   member - send messages, leave
// Direct chats have an owner (the creator) but roles do not matter there.
export type GroupRole = 'owner' | 'admin' | 'member';

export interface IConversation extends Document {
  type: 'direct' | 'group';
  name?: string;
  members: Types.ObjectId[];
  owner: Types.ObjectId;
  admins: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
  {
    type: { type: String, enum: ['direct', 'group'], required: true },
    name: { type: String, trim: true, maxlength: 100 },
    members: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    admins: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

export const Conversation = mongoose.model<IConversation>('Conversation', ConversationSchema);

export const roleOf = (conversation: IConversation, userId: string): GroupRole | undefined => {
  if (!conversation.members.some((m) => m.toString() === userId)) return undefined;
  if (conversation.owner.toString() === userId) return 'owner';
  if (conversation.admins.some((a) => a.toString() === userId)) return 'admin';
  return 'member';
};
