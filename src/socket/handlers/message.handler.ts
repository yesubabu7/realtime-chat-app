import { Server } from 'socket.io';
import { AppError } from '../../common/AppError';
import * as messageService from '../../modules/messages/message.service';
import { createTokenBucket } from '../rateLimiter';
import { conversationRoom } from '../rooms';
import { Ack, AuthSocket, safeHandler } from '../types';

// Bursts of up to 10 messages, then at most 2 per second.
const MESSAGE_BURST = 10;
const MESSAGES_PER_SECOND = 2;

export const registerMessageHandlers = (io: Server, socket: AuthSocket) => {
  const { user } = socket.data;
  const bucket = createTokenBucket(MESSAGE_BURST, MESSAGES_PER_SECOND);

  socket.on(
    'message:send',
    safeHandler(async (data: { conversationId?: string; text?: unknown }, ack?: Ack) => {
      if (!bucket.tryRemove()) {
        throw new AppError(429, 'You are sending messages too fast');
      }

      const conversationId = String(data?.conversationId ?? '');
      const { message } = await messageService.sendMessage(user, conversationId, data?.text);

      io.to(conversationRoom(conversationId)).emit('message:new', message);
      ack?.({ success: true, message });
    }),
  );
};
