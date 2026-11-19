import { cassandraClient } from '../../config/db';
import { types } from 'cassandra-driver';

export interface Message {
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: Date;
}

export const saveMessage = async (conversationId: string, senderId: string, senderName: string, text: string): Promise<Message> => {
  const messageId = types.TimeUuid.now();
  const createdAt = new Date();

  await cassandraClient.execute(
    'INSERT INTO messages (conversation_id, message_id, sender_id, sender_name, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [conversationId, messageId, senderId, senderName, text, createdAt],
    { prepare: true }
  );

  return {
    conversationId,
    messageId: messageId.toString(),
    senderId,
    senderName,
    text,
    createdAt,
  };
};

export const getMessages = async (conversationId: string, limit: number = 30, before?: string): Promise<Message[]> => {
  let query: string;
  let params: any[];

  if (before) {
    query = 'SELECT * FROM messages WHERE conversation_id = ? AND message_id < ? ORDER BY message_id DESC LIMIT ?';
    params = [conversationId, types.TimeUuid.fromString(before), limit];
  } else {
    query = 'SELECT * FROM messages WHERE conversation_id = ? ORDER BY message_id DESC LIMIT ?';
    params = [conversationId, limit];
  }

  const result = await cassandraClient.execute(query, params, { prepare: true });

  return result.rows.map((row) => ({
    conversationId: row.conversation_id,
    messageId: row.message_id.toString(),
    senderId: row.sender_id,
    senderName: row.sender_name,
    text: row.text,
    createdAt: row.created_at,
  }));
};
