import { types } from 'cassandra-driver';
import { cassandraClient } from '../../config/cassandra';

// Repository = the only code that talks to Cassandra for messages.
// Services call these functions and never write CQL themselves, so the
// storage could change later without touching business logic.
// Every query has the full primary key (conversation_id + message_id) or the
// partition key, so Cassandra always reads exactly one partition.

export interface MessageRow {
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: Date;
  editedAt?: Date;
  deleted: boolean;
  replyTo?: { messageId: string; senderName: string; text: string };
  reactions: Record<string, string>;
  attachmentId?: string;
}

const prepare = { prepare: true };

const toRow = (row: types.Row): MessageRow => ({
  conversationId: row.conversation_id,
  messageId: row.message_id.toString(),
  senderId: row.sender_id,
  senderName: row.sender_name,
  text: row.text ?? '',
  createdAt: row.created_at,
  editedAt: row.edited_at ?? undefined,
  deleted: row.deleted === true,
  replyTo: row.reply_to_id
    ? {
        messageId: row.reply_to_id.toString(),
        senderName: row.reply_to_sender,
        text: row.reply_to_text,
      }
    : undefined,
  reactions: row.reactions ?? {},
  attachmentId: row.attachment_id ?? undefined,
});

export const newMessageId = () => types.TimeUuid.now();

export const parseMessageId = (id: string) => types.TimeUuid.fromString(id);

export const insertMessage = async (input: {
  messageId: types.TimeUuid;
  conversationId: string;
  senderId: string;
  senderName: string;
  text: string;
  replyTo?: MessageRow['replyTo'];
  attachmentId?: string;
}): Promise<MessageRow> => {
  // The timeuuid already contains the time; using it for created_at keeps the
  // two in exact agreement (read receipts compare these timestamps).
  const createdAt = input.messageId.getDate();

  await cassandraClient.execute(
    `INSERT INTO messages (conversation_id, message_id, sender_id, sender_name, text, created_at,
       reply_to_id, reply_to_sender, reply_to_text, attachment_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.conversationId,
      input.messageId,
      input.senderId,
      input.senderName,
      input.text,
      createdAt,
      input.replyTo ? parseMessageId(input.replyTo.messageId) : null,
      input.replyTo?.senderName ?? null,
      input.replyTo?.text ?? null,
      input.attachmentId ?? null,
    ],
    prepare,
  );

  return {
    conversationId: input.conversationId,
    messageId: input.messageId.toString(),
    senderId: input.senderId,
    senderName: input.senderName,
    text: input.text,
    createdAt,
    deleted: false,
    replyTo: input.replyTo,
    reactions: {},
    attachmentId: input.attachmentId,
  };
};

export const findMessage = async (conversationId: string, messageId: string) => {
  const result = await cassandraClient.execute(
    'SELECT * FROM messages WHERE conversation_id = ? AND message_id = ?',
    [conversationId, parseMessageId(messageId)],
    prepare,
  );
  return result.first() ? toRow(result.first()) : undefined;
};

// Newest first. `before` is the messageId of the oldest message the client
// already has (cursor pagination), so each page continues where the last ended.
export const findMessages = async (
  conversationId: string,
  limit: number,
  before?: types.TimeUuid,
): Promise<MessageRow[]> => {
  const result = before
    ? await cassandraClient.execute(
        'SELECT * FROM messages WHERE conversation_id = ? AND message_id < ? ORDER BY message_id DESC LIMIT ?',
        [conversationId, before, limit],
        prepare,
      )
    : await cassandraClient.execute(
        'SELECT * FROM messages WHERE conversation_id = ? ORDER BY message_id DESC LIMIT ?',
        [conversationId, limit],
        prepare,
      );
  return result.rows.map(toRow);
};

export const updateMessageText = async (
  conversationId: string,
  messageId: string,
  text: string,
) => {
  await cassandraClient.execute(
    'UPDATE messages SET text = ?, edited_at = ? WHERE conversation_id = ? AND message_id = ?',
    [text, new Date(), conversationId, parseMessageId(messageId)],
    prepare,
  );
};

// Soft delete: the row stays, so replies and pagination cursors that point
// at it keep working; only the content is wiped.
export const markMessageDeleted = async (conversationId: string, messageId: string) => {
  await cassandraClient.execute(
    `UPDATE messages SET deleted = true, text = '', attachment_id = null, reactions = null
     WHERE conversation_id = ? AND message_id = ?`,
    [conversationId, parseMessageId(messageId)],
    prepare,
  );
};

// Sets or removes ONE map entry. Cassandra merges concurrent writes per
// entry, so this needs no read-modify-write and no locking.
export const setReaction = async (
  conversationId: string,
  messageId: string,
  userId: string,
  emoji: string | null,
) => {
  const id = parseMessageId(messageId);
  if (emoji) {
    await cassandraClient.execute(
      'UPDATE messages SET reactions[?] = ? WHERE conversation_id = ? AND message_id = ?',
      [userId, emoji, conversationId, id],
      prepare,
    );
  } else {
    await cassandraClient.execute(
      'DELETE reactions[?] FROM messages WHERE conversation_id = ? AND message_id = ?',
      [userId, conversationId, id],
      prepare,
    );
  }
};

// Deleting a whole partition is one cheap operation in Cassandra.
export const deleteConversationMessages = async (conversationId: string) => {
  await cassandraClient.execute(
    'DELETE FROM messages WHERE conversation_id = ?',
    [conversationId],
    prepare,
  );
};
