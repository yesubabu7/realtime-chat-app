import mongoose, { Schema, Document } from 'mongoose';

export interface IConversation extends Document {
  type: 'direct' | 'group';
  name?: string;
  members: mongoose.Types.ObjectId[];
  admin: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
  {
    type: { type: String, enum: ['direct', 'group'], required: true },
    name: { type: String },
    members: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
    admin: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

export const Conversation = mongoose.model<IConversation>('Conversation', ConversationSchema);
