import { isValidObjectId, PipelineStage, Types } from 'mongoose';
import { AppError } from '../../common/AppError';
import { withTransaction } from '../../common/transaction';
import { realtime } from '../../socket/emitter';
import { User } from '../auth/user.model';
import { TokenPayload } from '../auth/token';
import { deleteConversationMessages } from '../messages/message.repository';
import { Notification } from '../notifications/notification.model';
import { publishNotification } from '../notifications/notification.publisher';
import { Conversation, GroupRole, IConversation, LastMessage, roleOf } from './conversation.model';

const MEMBER_FIELDS = '-password';
const MAX_GROUP_SIZE = 256;

const ROLE_RANK: Record<GroupRole, number> = { owner: 3, admin: 2, member: 1 };

export const isMember = (conversation: IConversation, userId: string) =>
  roleOf(conversation, userId) !== undefined;

const withMembers = (conversation: IConversation) =>
  conversation.populate('members', MEMBER_FIELDS);

// Loads a conversation and checks the user belongs to it.
// Used by REST routes and Socket.io handlers alike, so the rule lives in one place.
export const getConversationForMember = async (conversationId: string, userId: string) => {
  if (!isValidObjectId(conversationId)) {
    throw AppError.badRequest('Invalid conversation id');
  }
  const conversation = await Conversation.findById(conversationId);
  if (!conversation) {
    throw AppError.notFound('Conversation not found');
  }
  if (!isMember(conversation, userId)) {
    throw AppError.forbidden('Not a member of this conversation');
  }
  return conversation;
};

// Loads a group and checks the user has at least the given role.
const getGroupWithRole = async (conversationId: string, userId: string, minimum: GroupRole) => {
  const conversation = await getConversationForMember(conversationId, userId);
  if (conversation.type !== 'group') {
    throw AppError.badRequest('This only works for group chats');
  }
  const role = roleOf(conversation, userId)!;
  if (ROLE_RANK[role] < ROLE_RANK[minimum]) {
    throw AppError.forbidden(`Only a group ${minimum} can do this`);
  }
  return { conversation, role };
};

const assertUsersExist = async (userIds: string[]) => {
  const found = await User.countDocuments({ _id: { $in: userIds } });
  if (found !== new Set(userIds).size) {
    throw AppError.notFound('One or more users not found');
  }
};

const notifyAddedToGroup = (
  conversation: IConversation,
  actor: TokenPayload,
  userIds: string[],
) => {
  const conversationId = String(conversation._id);
  for (const userId of userIds) {
    realtime.joinConversation(userId, conversationId);
    realtime.toUser(userId, 'conversation:added', { conversationId });
    publishNotification({
      recipientId: userId,
      senderId: actor.id,
      senderName: actor.username,
      type: 'group_added',
      conversationId,
      text: `${actor.username} added you to "${conversation.name}"`,
    });
  }
};

const broadcastUpdate = async (conversation: IConversation) => {
  const populated = await withMembers(conversation);
  realtime.toConversation(String(conversation._id), 'conversation:updated', populated);
  return populated;
};

export const createConversation = async (
  actor: TokenPayload,
  input: { type: 'direct' | 'group'; name?: string; members: string[] },
) => {
  const otherMembers = [...new Set(input.members)].filter((id) => id !== actor.id);

  if (input.type === 'direct') {
    if (otherMembers.length !== 1) {
      throw AppError.badRequest('Direct chat needs exactly 1 other member');
    }
    // A direct chat between two people should exist only once: reuse it.
    const existing = await Conversation.findOne({
      type: 'direct',
      members: { $all: [actor.id, otherMembers[0]], $size: 2 },
    });
    if (existing) {
      return { conversation: await withMembers(existing), created: false };
    }
  } else {
    if (!input.name) throw AppError.badRequest('Group name is required');
    if (otherMembers.length + 1 > MAX_GROUP_SIZE) {
      throw AppError.badRequest(`A group can have at most ${MAX_GROUP_SIZE} members`);
    }
  }

  await assertUsersExist(otherMembers);

  const conversation = await Conversation.create({
    type: input.type,
    name: input.type === 'group' ? input.name : undefined,
    members: [actor.id, ...otherMembers],
    owner: actor.id,
    admins: [],
  });

  realtime.joinConversation(actor.id, String(conversation._id));
  if (input.type === 'group') {
    notifyAddedToGroup(conversation, actor, otherMembers);
  } else {
    realtime.joinConversation(otherMembers[0], String(conversation._id));
    realtime.toUser(otherMembers[0], 'conversation:added', {
      conversationId: String(conversation._id),
    });
  }

  return { conversation: await withMembers(conversation), created: true };
};

// The conversation list in ONE database round trip, instead of
// 1 query for conversations + N queries for unread counts (the N+1 problem).
// Each stage feeds the next, like a Unix pipe.
export const listConversations = (userId: string) => {
  const me = new Types.ObjectId(userId);
  const pipeline: PipelineStage[] = [
    // 1. Only my conversations (uses the { members, updatedAt } index)...
    { $match: { members: me } },
    // 2. ...most recently active first (same index, no in-memory sort).
    { $sort: { updatedAt: -1 } },
    // 3. Join members from the users collection, without password hashes.
    {
      $lookup: {
        from: 'users',
        localField: 'members',
        foreignField: '_id',
        as: 'members',
        pipeline: [
          {
            $project: {
              username: 1,
              email: 1,
              lastSeenAt: 1,
              // Build the public avatar URL inside the database.
              avatarUrl: {
                $cond: [
                  { $ifNull: ['$avatarKey', false] },
                  { $concat: ['/files/public/', '$avatarKey'] },
                  null,
                ],
              },
            },
          },
        ],
      },
    },
    // 4. Count my unread notifications for each conversation
    //    (uses the { recipient, conversationId, read } index).
    {
      $lookup: {
        from: 'notifications',
        let: { conversationId: '$_id' },
        pipeline: [
          {
            $match: {
              recipient: me,
              read: false,
              $expr: { $eq: ['$conversationId', '$$conversationId'] },
            },
          },
          { $count: 'count' },
        ],
        as: 'unread',
      },
    },
    // 5. Flatten [{ count: 3 }] into unreadCount: 3, and drop helper fields.
    {
      $addFields: {
        unreadCount: { $ifNull: [{ $first: '$unread.count' }, 0] },
      },
    },
    { $project: { unread: 0, __v: 0 } },
  ];
  return Conversation.aggregate(pipeline);
};

// Just the ids, for joining socket rooms on connect.
export const listConversationIds = async (userId: string) => {
  const docs = await Conversation.find({ members: userId }, { _id: 1 }).lean();
  return docs.map((doc) => String(doc._id));
};

export const renameGroup = async (conversationId: string, actor: TokenPayload, name: string) => {
  const { conversation } = await getGroupWithRole(conversationId, actor.id, 'admin');
  conversation.name = name;
  await conversation.save();
  return broadcastUpdate(conversation);
};

export const addMembers = async (
  conversationId: string,
  actor: TokenPayload,
  userIds: string[],
) => {
  const { conversation } = await getGroupWithRole(conversationId, actor.id, 'admin');

  const newIds = [...new Set(userIds)].filter((id) => !isMember(conversation, id));
  if (newIds.length === 0) return withMembers(conversation);
  if (conversation.members.length + newIds.length > MAX_GROUP_SIZE) {
    throw AppError.badRequest(`A group can have at most ${MAX_GROUP_SIZE} members`);
  }
  await assertUsersExist(newIds);

  conversation.members.push(...newIds.map((id) => new Types.ObjectId(id)));
  await conversation.save();

  notifyAddedToGroup(conversation, actor, newIds);
  return broadcastUpdate(conversation);
};

// Removing someone else, or leaving (removing yourself).
export const removeMember = async (
  conversationId: string,
  actor: TokenPayload,
  targetId: string,
) => {
  const conversation = await getConversationForMember(conversationId, actor.id);
  if (conversation.type !== 'group') {
    throw AppError.badRequest('Cannot remove members from a direct chat');
  }

  const targetRole = roleOf(conversation, targetId);
  if (!targetRole) throw AppError.notFound('User is not in this group');

  if (targetId !== actor.id) {
    // You can only remove people below your own role: an admin cannot
    // remove another admin or the owner.
    const actorRole = roleOf(conversation, actor.id)!;
    if (ROLE_RANK[actorRole] <= ROLE_RANK[targetRole] || actorRole === 'member') {
      throw AppError.forbidden('You cannot remove this member');
    }
  }

  conversation.members = conversation.members.filter((m) => m.toString() !== targetId);
  conversation.admins = conversation.admins.filter((a) => a.toString() !== targetId);

  if (conversation.members.length === 0) {
    await deleteConversationData(conversation);
    return null;
  }

  // The owner left: hand the group to the longest-serving admin, else the
  // longest-serving member, so a group never ends up without an owner.
  if (targetRole === 'owner') {
    const nextOwner = conversation.admins[0] ?? conversation.members[0];
    conversation.owner = nextOwner;
    conversation.admins = conversation.admins.filter((a) => !a.equals(nextOwner));
  }

  await conversation.save();

  realtime.leaveConversation(targetId, conversationId);
  realtime.toUser(targetId, 'conversation:removed', { conversationId });
  return broadcastUpdate(conversation);
};

export const setMemberRole = async (
  conversationId: string,
  actor: TokenPayload,
  targetId: string,
  role: 'admin' | 'member',
) => {
  const { conversation } = await getGroupWithRole(conversationId, actor.id, 'owner');
  const targetRole = roleOf(conversation, targetId);
  if (!targetRole) throw AppError.notFound('User is not in this group');
  if (targetRole === 'owner') throw AppError.badRequest('Use transfer ownership instead');

  conversation.admins = conversation.admins.filter((a) => a.toString() !== targetId);
  if (role === 'admin') conversation.admins.push(new Types.ObjectId(targetId));
  await conversation.save();
  return broadcastUpdate(conversation);
};

export const transferOwnership = async (
  conversationId: string,
  actor: TokenPayload,
  targetId: string,
) => {
  const { conversation } = await getGroupWithRole(conversationId, actor.id, 'owner');
  if (targetId === actor.id) throw AppError.badRequest('You already own this group');
  if (!isMember(conversation, targetId)) throw AppError.notFound('User is not in this group');

  // The old owner stays on as an admin.
  conversation.admins = conversation.admins.filter((a) => a.toString() !== targetId);
  conversation.admins.push(conversation.owner);
  conversation.owner = new Types.ObjectId(targetId);
  await conversation.save();
  return broadcastUpdate(conversation);
};

export const deleteGroup = async (conversationId: string, actor: TokenPayload) => {
  const { conversation } = await getGroupWithRole(conversationId, actor.id, 'owner');
  await deleteConversationData(conversation);
};

const deleteConversationData = async (conversation: IConversation) => {
  const conversationId = String(conversation._id);

  // The MongoDB side is atomic: the conversation and its notifications are
  // deleted together or not at all. Cassandra cannot join a MongoDB
  // transaction, so messages are deleted after the commit; if that fails,
  // the orphaned messages are unreachable (no conversation) and harmless.
  await withTransaction(async (session) => {
    await Notification.deleteMany({ conversationId }, { session });
    await Conversation.deleteOne({ _id: conversationId }, { session });
  });
  await deleteConversationMessages(conversationId);

  realtime.toConversation(conversationId, 'conversation:deleted', { conversationId });
  for (const member of conversation.members) {
    realtime.leaveConversation(String(member), conversationId);
  }
};

// Called after every new message: keeps the list preview, ordering and
// counter in sync, all in one atomic update of one document.
export const recordLastMessage = (conversationId: string, lastMessage: LastMessage) =>
  Conversation.updateOne(
    { _id: conversationId },
    { $set: { lastMessage, updatedAt: lastMessage.createdAt }, $inc: { messageCount: 1 } },
  );
