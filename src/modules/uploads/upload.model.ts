import mongoose, { Schema, Document, Types } from 'mongoose';

// Metadata for every uploaded file. The bytes live in storage (disk or S3);
// this document says who uploaded it, where it may be used and what it is.
export interface IUpload extends Document {
  owner: Types.ObjectId;
  conversationId: Types.ObjectId;
  key: string;
  thumbnailKey?: string;
  originalName: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  // Set once the upload is sent in a message; it can then not be reused.
  messageId?: string;
  createdAt: Date;
}

const UploadSchema = new Schema<IUpload>(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    key: { type: String, required: true, unique: true },
    thumbnailKey: String,
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    width: Number,
    height: Number,
    messageId: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Lets a file route check "is this key part of a conversation I'm in?"
UploadSchema.index({ conversationId: 1, createdAt: -1 });

export const Upload = mongoose.model<IUpload>('Upload', UploadSchema);

export interface Attachment {
  uploadId: string;
  url: string;
  thumbnailUrl?: string;
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
}
