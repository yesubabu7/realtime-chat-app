import { types } from 'cassandra-driver';
import { cassandraClient } from '../../config/cassandra';

// Repository = the only code that talks to Cassandra for messages.
// Services call these functions and never write CQL themselves, so the
// storage could change later without touching business logic.

export interface Message {
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: Date;
}

export const insertMessage = async (
  conversationId: string,
  senderId: string,
  senderName: string,
  text: string,
): Promise<Message> => {
  // A timeuuid sorts by time and is unique, so it works as both id and cursor.
  const messageId = types.TimeUuid.now();
  const createdAt = new Date();

  await cassandraClient.execute(
    'INSERT INTO messages (conversation_id, message_id, sender_id, sender_name, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [conversationId, messageId, senderId, senderName, text, createdAt],
    { prepare: true },
  );

  return { conversationId, messageId: messageId.toString(), senderId, senderName, text, createdAt };
};

// Newest first. `before` is the messageId of the oldest message the client
// already has (cursor pagination), so each page continues where the last ended.
export const findMessages = async (
  conversationId: string,
  limit: number,
  before?: types.TimeUuid,
): Promise<Message[]> => {
  const result = before
    ? await cassandraClient.execute(
        'SELECT * FROM messages WHERE conversation_id = ? AND message_id < ? ORDER BY message_id DESC LIMIT ?',
        [conversationId, before, limit],
        { prepare: true },
      )
    : await cassandraClient.execute(
        'SELECT * FROM messages WHERE conversation_id = ? ORDER BY message_id DESC LIMIT ?',
        [conversationId, limit],
        { prepare: true },
      );

  return result.rows.map((row) => ({
    conversationId: row.conversation_id,
    messageId: row.message_id.toString(),
    senderId: row.sender_id,
    senderName: row.sender_name,
    text: row.text,
    createdAt: row.created_at,
  }));
};

// Deleting a whole partition is one cheap operation in Cassandra.
export const deleteConversationMessages = async (conversationId: string) => {
  await cassandraClient.execute(
    'DELETE FROM messages WHERE conversation_id = ?',
    [conversationId],
    {
      prepare: true,
    },
  );
};
