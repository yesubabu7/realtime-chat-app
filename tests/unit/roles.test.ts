import { Types } from 'mongoose';
import { Conversation, roleOf } from '../../src/modules/conversations/conversation.model';

const id = () => new Types.ObjectId();

describe('roleOf', () => {
  const owner = id(),
    admin = id(),
    member = id(),
    stranger = id();
  // new Model() builds a document in memory: no database involved.
  const group = new Conversation({
    type: 'group',
    name: 'Team',
    members: [owner, admin, member],
    owner,
    admins: [admin],
  });

  it.each([
    [owner, 'owner'],
    [admin, 'admin'],
    [member, 'member'],
    [stranger, undefined],
  ])('%s -> %s', (user, expected) => {
    expect(roleOf(group, String(user))).toBe(expected);
  });
});
