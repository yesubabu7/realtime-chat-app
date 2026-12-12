import { Server } from 'socket.io';
import { conversationRoom, userRoom } from './rooms';

// Lets services push real-time events without importing the socket setup.
// Before the server starts (or in tests) there is no io, and every call is a no-op.
let io: Server | undefined;

export const setIO = (server: Server) => {
  io = server;
};

export const realtime = {
  toUser(userId: string, event: string, payload: unknown) {
    io?.to(userRoom(userId)).emit(event, payload);
  },

  toConversation(conversationId: string, event: string, payload: unknown) {
    io?.to(conversationRoom(conversationId)).emit(event, payload);
  },

  // Put every open tab of a user into, or out of, a conversation room.
  joinConversation(userId: string, conversationId: string) {
    io?.in(userRoom(userId)).socketsJoin(conversationRoom(conversationId));
  },

  leaveConversation(userId: string, conversationId: string) {
    io?.in(userRoom(userId)).socketsLeave(conversationRoom(conversationId));
  },

  // Logout everywhere: close the user's live socket connections too.
  disconnectUser(userId: string) {
    io?.in(userRoom(userId)).disconnectSockets(true);
  },
};
