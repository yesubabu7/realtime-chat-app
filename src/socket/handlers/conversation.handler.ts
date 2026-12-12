import { getConversationForMember } from '../../modules/conversations/conversation.service';
import { conversationRoom } from '../rooms';
import { Ack, AuthSocket, safeHandler } from '../types';

export const registerConversationHandlers = (socket: AuthSocket) => {
  const { user } = socket.data;

  // Join a conversation's room after being added to it or creating it.
  // SECURITY FIX: this used to join any room id it was given, so any logged-in
  // user could listen to any conversation. Now membership is checked first.
  socket.on(
    'conversation:join',
    safeHandler(async (conversationId: unknown, ack?: Ack) => {
      const id = String(conversationId ?? '');
      await getConversationForMember(id, user.id);
      await socket.join(conversationRoom(id));
      ack?.({ success: true });
    }),
  );

  // Typing events go only to rooms this socket has joined, which means rooms
  // it was allowed into. socket.to(room) would otherwise work for any room.
  socket.on('typing:start', (data: { conversationId?: string }) => {
    const room = conversationRoom(String(data?.conversationId ?? ''));
    if (!socket.rooms.has(room)) return;
    socket.to(room).emit('typing:start', {
      userId: user.id,
      username: user.username,
      conversationId: data.conversationId,
    });
  });

  socket.on('typing:stop', (data: { conversationId?: string }) => {
    const room = conversationRoom(String(data?.conversationId ?? ''));
    if (!socket.rooms.has(room)) return;
    socket.to(room).emit('typing:stop', { userId: user.id, conversationId: data.conversationId });
  });
};
