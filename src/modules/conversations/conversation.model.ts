import mongoose, { Schema, Document, Types } from 'mongoose';

// Group roles, highest first:
//   owner  - one per group; everything, including promoting admins and deleting the group
//   admin  - add/remove regular members, rename the group
//   member - send messages, leave
// Direct chats have an owner (the creator) but roles do not matter there.
export type GroupRole = 'owner' | 'admin' | 'member';

// Denormalized copy of the newest message. The message itself lives in
// Cassandra; keeping a small copy here lets the conversation list show a
// preview without one Cassandra query per conversation.
export interface LastMessage {
  messageId: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: Date;
}

export interface PinnedMessage {
  messageId: string;
  senderName: string;
  text: string;
  pinnedBy: string;
  pinnedAt: Date;
}

// Per member: the time of the newest message they have received / read.
// A message shows ✓✓ (read) when its createdAt <= every other member's readUpTo.
// Storing a "high-water mark" per member is O(members) instead of
// O(messages x members) rows of "who read what".
export interface Receipt {
  deliveredUpTo?: Date;
  readUpTo?: Date;
}

export interface IConversation extends Document {
  type: 'direct' | 'group';
  name?: string;
  members: Types.ObjectId[];
  owner: Types.ObjectId;
  admins: Types.ObjectId[];
  lastMessage?: LastMessage;
  messageCount: number;
  pinned: PinnedMessage[];
  receipts: Record<string, Receipt>;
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
    lastMessage: {
      _id: false,
      messageId: String,
      senderId: String,
      senderName: String,
      text: String,
      createdAt: Date,
    },
    messageCount: { type: Number, default: 0 },
    pinned: [
      {
        _id: false,
        messageId: String,
        senderName: String,
        text: String,
        pinnedBy: String,
        pinnedAt: Date,
      },
    ],
    // Keyed by userId. Mixed + atomic $max updates (see message.service).
    receipts: { type: Schema.Types.Mixed, default: {} },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

// "My conversations, most recent first": equality on members (a multikey
// index over the array), then sort on updatedAt, served entirely by the index.
ConversationSchema.index({ members: 1, updatedAt: -1 });
// Finding an existing direct chat between two users.
ConversationSchema.index({ type: 1, members: 1 });

export const Conversation = mongoose.model<IConversation>('Conversation', ConversationSchema);

export const roleOf = (conversation: IConversation, userId: string): GroupRole | undefined => {
  if (!conversation.members.some((m) => m.toString() === userId)) return undefined;
  if (conversation.owner.toString() === userId) return 'owner';
  if (conversation.admins.some((a) => a.toString() === userId)) return 'admin';
  return 'member';
};
