import { Server } from 'socket.io';
import { redisClient } from '../../config/redis';
import { userRoom } from '../rooms';
import { Ack, AuthSocket, safeHandler } from '../types';
import { logger } from '../../common/logger';
import { touchLastSeen } from '../../modules/users/user.service';

const ONLINE_TTL_SECONDS = 60;
const MAX_STATUS_LOOKUP = 200;

const onlineKey = (userId: string) => `online:${userId}`;

// The key expires by itself if the client stops sending heartbeats
// (closed laptop, lost network), so nobody stays "online" forever.
const markOnline = (userId: string) =>
  redisClient.set(onlineKey(userId), 'true', { EX: ONLINE_TTL_SECONDS });

export const registerPresenceHandlers = async (io: Server, socket: AuthSocket) => {
  const { user } = socket.data;

  await markOnline(user.id);
  socket.broadcast.emit('user:online', { userId: user.id, username: user.username });

  socket.on(
    'heartbeat',
    safeHandler(async () => {
      await markOnline(user.id);
    }),
  );

  socket.on(
    'users:online',
    safeHandler(async (userIds: unknown, ack?: Ack) => {
      const ids = Array.isArray(userIds) ? userIds.slice(0, MAX_STATUS_LOOKUP).map(String) : [];
      // One MGET round trip instead of one GET per user.
      const values = ids.length ? await redisClient.mGet(ids.map(onlineKey)) : [];
      const statuses: Record<string, boolean> = {};
      ids.forEach((id, i) => {
        statuses[id] = values[i] === 'true';
      });
      ack?.(statuses);
    }),
  );

  socket.on('disconnect', async () => {
    // With two tabs open, closing one must not mark the user offline.
    // The disconnected socket has already left its rooms here.
    const remaining = await io.in(userRoom(user.id)).fetchSockets();
    if (remaining.length > 0) return;

    const lastSeenAt = new Date();
    await Promise.all([redisClient.del(onlineKey(user.id)), touchLastSeen(user.id)]).catch((err) =>
      logger.error({ err }, 'Failed to record user going offline'),
    );
    socket.broadcast.emit('user:offline', { userId: user.id, username: user.username, lastSeenAt });
  });
};
