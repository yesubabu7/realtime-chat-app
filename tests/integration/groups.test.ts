import {
  auth,
  connectSocket,
  emitAck,
  nextEvent,
  registerUser,
  startApp,
  type TestUser,
} from '../helpers';

let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app.stop());

describe('group roles and permissions', () => {
  let owner: TestUser, admin: TestUser, member: TestUser, outsider: TestUser;
  let groupId: string;

  beforeAll(async () => {
    [owner, admin, member, outsider] = await Promise.all(
      ['own', 'adm', 'mem', 'out'].map((p) => registerUser(app.url, p)),
    );
    const res = await app
      .http()
      .post('/conversations')
      .set(auth(owner.token))
      .send({ type: 'group', name: 'Team', members: [admin.id, member.id] });
    expect(res.status).toBe(201);
    expect(res.body.owner).toBe(owner.id);
    groupId = res.body._id;
  });

  const as = (user: TestUser) => ({
    patch: (path: string, body: object) => app.http().patch(path).set(auth(user.token)).send(body),
    post: (path: string, body: object) => app.http().post(path).set(auth(user.token)).send(body),
    del: (path: string) => app.http().delete(path).set(auth(user.token)),
  });

  it('only the owner can promote', async () => {
    expect(
      (
        await as(member).patch(`/conversations/${groupId}/members/${admin.id}/role`, {
          role: 'admin',
        })
      ).status,
    ).toBe(403);
    const res = await as(owner).patch(`/conversations/${groupId}/members/${admin.id}/role`, {
      role: 'admin',
    });
    expect(res.status).toBe(200);
    expect(res.body.admins).toContain(admin.id);
  });

  it('admins can add members; members cannot', async () => {
    expect(
      (await as(member).post(`/conversations/${groupId}/members`, { userId: outsider.id })).status,
    ).toBe(403);

    const socket = await connectSocket(app.url, outsider.token);
    const added = nextEvent(socket, 'conversation:added');
    const res = await as(admin).post(`/conversations/${groupId}/members`, { userId: outsider.id });
    expect(res.status).toBe(200);
    await expect(added).resolves.toEqual({ conversationId: groupId });
    socket.disconnect();
  });

  it('a removed member is told live and can no longer send', async () => {
    const socket = await connectSocket(app.url, outsider.token);
    const removed = nextEvent(socket, 'conversation:removed');
    expect((await as(admin).del(`/conversations/${groupId}/members/${outsider.id}`)).status).toBe(
      200,
    );
    await removed;

    const ack = await emitAck<{ error?: string }>(socket, 'message:send', {
      conversationId: groupId,
      text: 'hi',
    });
    expect(ack.error).toBeDefined();
    socket.disconnect();
  });

  it('admins cannot remove the owner', async () => {
    expect((await as(admin).del(`/conversations/${groupId}/members/${owner.id}`)).status).toBe(403);
  });

  it('ownership transfers, and the old owner becomes an admin', async () => {
    const res = await as(owner).post(`/conversations/${groupId}/transfer-ownership`, {
      userId: admin.id,
    });
    expect(res.status).toBe(200);
    expect(res.body.owner).toBe(admin.id);
    expect(res.body.admins).toContain(owner.id);
  });

  it('only the owner can delete; members are told live', async () => {
    expect((await as(owner).del(`/conversations/${groupId}`)).status).toBe(403); // no longer the owner

    const socket = await connectSocket(app.url, member.token);
    const deleted = nextEvent(socket, 'conversation:deleted');
    expect((await as(admin).del(`/conversations/${groupId}`)).status).toBe(204);
    await deleted;
    socket.disconnect();

    const list = await app.http().get('/conversations').set(auth(member.token));
    expect(list.body.map((c: { _id: string }) => c._id)).not.toContain(groupId);
  });
});
