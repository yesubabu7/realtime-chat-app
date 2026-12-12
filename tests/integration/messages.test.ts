import type { Socket } from 'socket.io-client';
import {
  auth,
  connectSocket,
  emitAck,
  nextEvent,
  registerUser,
  startApp,
  type TestUser,
} from '../helpers';

interface Message {
  messageId: string;
  text: string;
  senderId: string;
  deleted: boolean;
  editedAt?: string;
  reactions: Record<string, string>;
  replyTo?: { messageId: string; text: string };
  clientId?: string;
}
type Ack = { success?: boolean; error?: string; message?: Message };

let app: Awaited<ReturnType<typeof startApp>>;
let alice: TestUser, bob: TestUser, eve: TestUser;
let sa: Socket, sb: Socket, se: Socket;
let chatId: string;

beforeAll(async () => {
  app = await startApp();
  [alice, bob, eve] = await Promise.all(['ali', 'bob', 'eve'].map((p) => registerUser(app.url, p)));
  const res = await app
    .http()
    .post('/conversations')
    .set(auth(alice.token))
    .send({ type: 'direct', members: [bob.id] });
  chatId = res.body._id;
  // Connect after the chat exists: sockets join their conversation rooms on connect.
  [sa, sb, se] = await Promise.all([alice, bob, eve].map((u) => connectSocket(app.url, u.token)));
});

afterAll(async () => {
  [sa, sb, se].forEach((s) => s.disconnect());
  await app.stop();
});

const send = (socket: Socket, data: object) =>
  emitAck<Ack>(socket, 'message:send', { conversationId: chatId, ...data });

describe('sending', () => {
  it('delivers to the other member and echoes the clientId', async () => {
    const received = nextEvent<Message>(sb, 'message:new');
    const ack = await send(sa, { text: 'hello bob', clientId: 'tmp-1' });
    expect(ack.success).toBe(true);
    expect(ack.message).toMatchObject({ text: 'hello bob', senderId: alice.id, clientId: 'tmp-1' });
    expect(await received).toMatchObject({ messageId: ack.message!.messageId, clientId: 'tmp-1' });
  });

  it('refuses non-members', async () => {
    const ack = await send(se, { text: 'let me in' });
    expect(ack.success).toBeFalsy();
  });

  it('validates text', async () => {
    expect((await send(sa, { text: '   ' })).error).toMatch(/required/);
    expect((await send(sa, { text: 'x'.repeat(5001) })).error).toMatch(/longer/);
  });

  it('rate-limits floods per socket', async () => {
    const acks = await Promise.all(
      Array.from({ length: 15 }, (_, i) => send(sb, { text: `spam ${i}` })),
    );
    expect(acks.filter((a) => a.error?.match(/too fast/)).length).toBeGreaterThan(0);
  });

  it('pages history newest-first with a cursor', async () => {
    const page1 = await app
      .http()
      .get(`/conversations/${chatId}/messages?limit=3`)
      .set(auth(alice.token));
    expect(page1.body).toHaveLength(3);
    const cursor = page1.body[2].messageId;
    const page2 = await app
      .http()
      .get(`/conversations/${chatId}/messages?limit=3&before=${cursor}`)
      .set(auth(alice.token));
    const ids1 = page1.body.map((m: Message) => m.messageId);
    expect(page2.body.every((m: Message) => !ids1.includes(m.messageId))).toBe(true);
  });
});

describe('editing, reactions, replies, deleting', () => {
  let original: Message;
  beforeAll(async () => {
    await new Promise((r) => setTimeout(r, 1500)); // let the rate limiter refill
    original = (await send(sa, { text: 'original text' })).message!;
  });

  it('edits own messages and broadcasts the change', async () => {
    const updated = nextEvent<Message>(sb, 'message:updated');
    const ack = await emitAck<Ack>(sa, 'message:edit', {
      conversationId: chatId,
      messageId: original.messageId,
      text: 'edited',
    });
    expect(ack.success).toBe(true);
    expect(await updated).toMatchObject({ text: 'edited', editedAt: expect.any(String) });
  });

  it("refuses to edit someone else's message", async () => {
    const ack = await emitAck<Ack>(sb, 'message:edit', {
      conversationId: chatId,
      messageId: original.messageId,
      text: 'x',
    });
    expect(ack.error).toMatch(/own messages/);
  });

  it('keeps one reaction per user, independently', async () => {
    await emitAck(sa, 'message:react', {
      conversationId: chatId,
      messageId: original.messageId,
      emoji: '👍',
    });
    const ack = await emitAck<Ack>(sb, 'message:react', {
      conversationId: chatId,
      messageId: original.messageId,
      emoji: '❤️',
    });
    expect(ack.message!.reactions).toEqual({ [alice.id]: '👍', [bob.id]: '❤️' });

    const removed = await emitAck<Ack>(sa, 'message:react', {
      conversationId: chatId,
      messageId: original.messageId,
      emoji: null,
    });
    expect(removed.message!.reactions).toEqual({ [bob.id]: '❤️' });
  });

  it('stores a quote of the message being replied to', async () => {
    const ack = await send(sb, { text: 'answer', replyToId: original.messageId });
    expect(ack.message!.replyTo).toMatchObject({ messageId: original.messageId, text: 'edited' });
  });

  it('soft-deletes: content is wiped, the message stays', async () => {
    const ack = await emitAck<Ack>(sa, 'message:delete', {
      conversationId: chatId,
      messageId: original.messageId,
    });
    expect(ack.success).toBe(true);
    const history = await app
      .http()
      .get(`/conversations/${chatId}/messages?limit=10`)
      .set(auth(bob.token));
    const deleted = history.body.find((m: Message) => m.messageId === original.messageId);
    expect(deleted).toMatchObject({ deleted: true, text: '', reactions: {} });
  });
});

describe('receipts and unread counts', () => {
  it('moves the read mark forward only ($max)', async () => {
    const msg = (await send(sa, { text: 'read me' })).message!;
    const receipt = nextEvent<{ userId: string; readUpTo: string }>(sa, 'receipt:updated');
    await emitAck(sb, 'message:read', { conversationId: chatId, messageId: msg.messageId });
    const { readUpTo } = await receipt;
    expect(Date.parse(readUpTo)).toBeGreaterThan(0);

    // A late receipt for an older message must not move it back.
    await emitAck(sb, 'message:read', {
      conversationId: chatId,
      messageId: '00000000-0000-1000-8000-000000000000',
    });
    const list = await app.http().get('/conversations').set(auth(alice.token));
    const chat = list.body.find((c: { _id: string }) => c._id === chatId);
    expect(chat.receipts[bob.id].readUpTo).toBe(readUpTo);
  });

  it('counts unread per conversation and clears it', async () => {
    // Bob read everything above (a read receipt also clears his notifications).
    await send(sa, { text: 'one more' });
    await new Promise((r) => setTimeout(r, 1000)); // notifications go through RabbitMQ
    let list = await app.http().get('/conversations').set(auth(bob.token));
    expect(list.body.find((c: { _id: string }) => c._id === chatId).unreadCount).toBeGreaterThan(0);

    await app.http().put(`/notifications/read-conversation/${chatId}`).set(auth(bob.token));
    list = await app.http().get('/conversations').set(auth(bob.token));
    expect(list.body.find((c: { _id: string }) => c._id === chatId).unreadCount).toBe(0);
  });
});
