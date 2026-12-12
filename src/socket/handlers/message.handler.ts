import { Server } from 'socket.io';
import { AppError } from '../../common/AppError';
import * as messageService from '../../modules/messages/message.service';
import { createTokenBucket } from '../rateLimiter';
import { conversationRoom } from '../rooms';
import { Ack, AuthSocket, safeHandler } from '../types';

// Bursts of up to 10 messages, then at most 2 per second.
const MESSAGE_BURST = 10;
const MESSAGES_PER_SECOND = 2;

interface MessageRef {
  conversationId?: string;
  messageId?: string;
}

const ids = (data: MessageRef) => ({
  conversationId: String(data?.conversationId ?? ''),
  messageId: String(data?.messageId ?? ''),
});

export const registerMessageHandlers = (io: Server, socket: AuthSocket) => {
  const { user } = socket.data;
  const sendBucket = createTokenBucket(MESSAGE_BURST, MESSAGES_PER_SECOND);
  // Edits, deletes and reactions share a separate, similar budget.
  const actionBucket = createTokenBucket(20, 5);

  const limited = (bucket: ReturnType<typeof createTokenBucket>) => {
    if (!bucket.tryRemove()) throw new AppError(429, 'You are sending messages too fast');
  };

  socket.on(
    'message:send',
    safeHandler(
      async (
        data: {
          conversationId?: string;
          text?: unknown;
          replyToId?: string;
          attachmentId?: string;
          clientId?: unknown;
        },
        ack?: Ack,
      ) => {
        limited(sendBucket);
        const conversationId = String(data?.conversationId ?? '');
        const message = await messageService.sendMessage(user, {
          conversationId,
          text: data?.text,
          replyToId: typeof data?.replyToId === 'string' ? data.replyToId : undefined,
          attachmentId: typeof data?.attachmentId === 'string' ? data.attachmentId : undefined,
        });
        // clientId is the sender's temporary id for its optimistic message.
        // Echoing it lets the sender swap the placeholder for the real message
        // whether the broadcast or the ack arrives first. It is not stored.
        const clientId =
          typeof data?.clientId === 'string' ? data.clientId.slice(0, 64) : undefined;
        const payload = clientId ? { ...message, clientId } : message;
        io.to(conversationRoom(conversationId)).emit('message:new', payload);
        ack?.({ success: true, message: payload });
      },
    ),
  );

  socket.on(
    'message:edit',
    safeHandler(async (data: MessageRef & { text?: unknown }, ack?: Ack) => {
      limited(actionBucket);
      const { conversationId, messageId } = ids(data);
      const message = await messageService.editMessage(user, conversationId, messageId, data?.text);
      ack?.({ success: true, message });
    }),
  );

  socket.on(
    'message:delete',
    safeHandler(async (data: MessageRef, ack?: Ack) => {
      limited(actionBucket);
      const { conversationId, messageId } = ids(data);
      await messageService.deleteMessage(user, conversationId, messageId);
      ack?.({ success: true });
    }),
  );

  socket.on(
    'message:react',
    safeHandler(async (data: MessageRef & { emoji?: unknown }, ack?: Ack) => {
      limited(actionBucket);
      const { conversationId, messageId } = ids(data);
      const message = await messageService.reactToMessage(
        user,
        conversationId,
        messageId,
        data?.emoji ?? null,
      );
      ack?.({ success: true, message });
    }),
  );

  // Receipts fire often (every message shown), so membership is checked by
  // room instead of a database query: a socket is only ever placed in rooms
  // of conversations it belongs to, and removed when it leaves them.
  const receiptHandler = (kind: 'read' | 'delivered') =>
    safeHandler(async (data: MessageRef, ack?: Ack) => {
      const { conversationId, messageId } = ids(data);
      if (!socket.rooms.has(conversationRoom(conversationId))) {
        throw AppError.forbidden('Not a member of this conversation');
      }
      await messageService.markReceipt(user.id, conversationId, messageId, kind);
      ack?.({ success: true });
    });

  socket.on('message:read', receiptHandler('read'));
  socket.on('message:delivered', receiptHandler('delivered'));
};
