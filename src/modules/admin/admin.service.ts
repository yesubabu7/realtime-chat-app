import { redisClient } from '../../config/redis';
import { User } from '../auth/user.model';
import { Conversation } from '../conversations/conversation.model';
import { DailyStat } from './dailyStat.model';

const DAYS = 14;

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

// $facet runs several independent pipelines over the same input in ONE
// query, so the dashboard needs one round trip per collection, not one
// per number on the screen.
const userStats = async () => {
  const [result] = await User.aggregate([
    {
      $facet: {
        total: [{ $count: 'count' }],
        newLast7Days: [{ $match: { createdAt: { $gte: daysAgo(7) } } }, { $count: 'count' }],
        signupsPerDay: [
          { $match: { createdAt: { $gte: daysAgo(DAYS) } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, date: '$_id', count: 1 } },
        ],
      },
    },
  ]);
  return {
    total: result.total[0]?.count ?? 0,
    newLast7Days: result.newLast7Days[0]?.count ?? 0,
    signupsPerDay: result.signupsPerDay,
  };
};

const conversationStats = async () => {
  const [result] = await Conversation.aggregate([
    {
      $facet: {
        byType: [{ $group: { _id: '$type', count: { $sum: 1 } } }],
        groups: [
          { $match: { type: 'group' } },
          { $group: { _id: null, avgSize: { $avg: { $size: '$members' } } } },
        ],
        mostActiveGroups: [
          { $match: { type: 'group' } },
          { $sort: { messageCount: -1 } },
          { $limit: 5 },
          {
            $project: {
              _id: 0,
              id: '$_id',
              name: 1,
              messageCount: 1,
              memberCount: { $size: '$members' },
            },
          },
        ],
      },
    },
  ]);
  const byType = Object.fromEntries(
    result.byType.map((t: { _id: string; count: number }) => [t._id, t.count]),
  );
  return {
    direct: byType.direct ?? 0,
    groups: byType.group ?? 0,
    averageGroupSize: Math.round((result.groups[0]?.avgSize ?? 0) * 10) / 10,
    mostActiveGroups: result.mostActiveGroups,
  };
};

const messageStats = async () => {
  const since = daysAgo(DAYS).toISOString().slice(0, 10);
  const days = await DailyStat.aggregate([
    { $match: { date: { $gte: since } } },
    { $sort: { date: 1 } },
    { $project: { _id: 0, date: 1, messages: 1, activeUsers: { $size: '$activeUsers' } } },
  ]);
  return {
    perDay: days,
    totalLast14Days: days.reduce((sum, d) => sum + d.messages, 0),
  };
};

// SCAN walks the keyspace in small batches without blocking Redis
// (unlike KEYS, which blocks every other client until it finishes).
const countOnlineUsers = async () => {
  let count = 0;
  for await (const keys of redisClient.scanIterator({ MATCH: 'online:*', COUNT: 500 })) {
    count += keys.length;
  }
  return count;
};

export const getStats = async () => {
  const [users, conversations, messages, onlineNow] = await Promise.all([
    userStats(),
    conversationStats(),
    messageStats(),
    countOnlineUsers(),
  ]);
  return { users: { ...users, onlineNow }, conversations, messages, generatedAt: new Date() };
};
