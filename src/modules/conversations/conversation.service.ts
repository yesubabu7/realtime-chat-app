import { isValidObjectId } from 'mongoose';
import { AppError } from '../../common/AppError';
import { User } from '../auth/user.model';
import { Conversation, IConversation } from './conversation.model';

const MEMBER_FIELDS = '-password';

export const isMember = (conversation: IConversation, userId: string) =>
  conversation.members.some((member) => member.toString() === userId);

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

const assertUsersExist = async (userIds: string[]) => {
  if (!userIds.every(isValidObjectId)) {
    throw AppError.badRequest('Invalid user id');
  }
  const found = await User.countDocuments({ _id: { $in: userIds } });
  if (found !== new Set(userIds).size) {
    throw AppError.notFound('One or more users not found');
  }
};

export const createConversation = async (
  userId: string,
  input: { type?: string; name?: string; members?: unknown },
) => {
  const { type, name, members } = input;
  if (!type || !Array.isArray(members)) {
    throw AppError.badRequest('type and members are required');
  }
  if (type !== 'direct' && type !== 'group') {
    throw AppError.badRequest('type must be "direct" or "group"');
  }

  const otherMembers = [...new Set(members.map(String))].filter((id) => id !== userId);

  if (type === 'direct') {
    if (otherMembers.length !== 1) {
      throw AppError.badRequest('Direct chat needs exactly 1 other member');
    }
    // A direct chat between two people should exist only once: reuse it.
    const existing = await Conversation.findOne({
      type: 'direct',
      members: { $all: [userId, otherMembers[0]], $size: 2 },
    });
    if (existing) {
      return { conversation: await existing.populate('members', MEMBER_FIELDS), created: false };
    }
  }

  await assertUsersExist(otherMembers);

  const conversation = await Conversation.create({
    type,
    name: type === 'group' ? name : undefined,
    members: [userId, ...otherMembers],
    admin: userId,
  });

  return { conversation: await conversation.populate('members', MEMBER_FIELDS), created: true };
};

export const listConversations = (userId: string) =>
  Conversation.find({ members: userId }).populate('members', MEMBER_FIELDS).sort({ updatedAt: -1 });

export const addMember = async (conversationId: string, actorId: string, newMemberId?: string) => {
  if (!newMemberId) {
    throw AppError.badRequest('userId is required');
  }

  const conversation = await getConversationForMember(conversationId, actorId);
  if (conversation.admin.toString() !== actorId) {
    throw AppError.forbidden('Only admin can add members');
  }
  if (conversation.type !== 'group') {
    throw AppError.badRequest('Cannot add members to direct chat');
  }

  if (!isMember(conversation, newMemberId)) {
    await assertUsersExist([newMemberId]);
    conversation.members.push(newMemberId as never);
    await conversation.save();
  }

  return conversation.populate('members', MEMBER_FIELDS);
};

export const removeMember = async (conversationId: string, actorId: string, memberId: string) => {
  const conversation = await getConversationForMember(conversationId, actorId);

  // The admin can remove anyone; everyone else can only remove themselves (leave).
  const isAdmin = conversation.admin.toString() === actorId;
  if (!isAdmin && memberId !== actorId) {
    throw AppError.forbidden('Not allowed');
  }

  conversation.members = conversation.members.filter(
    (member) => member.toString() !== memberId,
  ) as typeof conversation.members;
  await conversation.save();

  return conversation.populate('members', MEMBER_FIELDS);
};

export const touchConversation = (conversationId: string) =>
  Conversation.updateOne({ _id: conversationId }, { updatedAt: new Date() });
