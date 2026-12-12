import { Server } from 'socket.io';
import * as messageService from '../../modules/messages/message.service';
import { conversationRoom } from '../rooms';
import { Ack, AuthSocket, safeHandler } from '../types';

export const registerMessageHandlers = (io: Server, socket: AuthSocket) => {
  const { user } = socket.data;

  socket.on(
    'message:send',
    safeHandler(async (data: { conversationId?: string; text?: unknown }, ack?: Ack) => {
      const conversationId = String(data?.conversationId ?? '');
      const { message } = await messageService.sendMessage(user, conversationId, data?.text);

      io.to(conversationRoom(conversationId)).emit('message:new', message);
      ack?.({ success: true, message });
    }),
  );
};
