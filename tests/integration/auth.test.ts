import request from 'supertest';
import {
  auth,
  connectSocket,
  PASSWORD,
  refreshCookie,
  registerUser,
  startApp,
  uniqueName,
} from '../helpers';

let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app.stop());

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('register & login', () => {
  it('returns an access token in the body and the refresh token only as an httpOnly cookie', async () => {
    const username = uniqueName('reg');
    const res = await app
      .http()
      .post('/auth/register')
      .send({ username, email: `${username}@test.local`, password: PASSWORD });

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toMatch(/refresh/i);
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).join(';');
    expect(cookie).toMatch(/refresh_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/auth/);
  });

  it('rejects invalid input with field details', async () => {
    const res = await app
      .http()
      .post('/auth/register')
      .send({ username: 'x', email: 'nope', password: '1' });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: { field: string }) => d.field).sort()).toEqual([
      'email',
      'password',
      'username',
    ]);
  });

  it('rejects a duplicate email with 409', async () => {
    const user = await registerUser(app.url);
    const res = await app
      .http()
      .post('/auth/register')
      .send({ username: uniqueName('dup'), email: user.email, password: PASSWORD });
    expect(res.status).toBe(409);
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    const user = await registerUser(app.url);
    const wrongPassword = await app
      .http()
      .post('/auth/login')
      .send({ email: user.email, password: 'wrong-pass-1' });
    const unknown = await app
      .http()
      .post('/auth/login')
      .send({ email: 'nobody@test.local', password: 'wrong-pass-1' });
    expect(wrongPassword.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknown.body);
  });

  it('blocks NoSQL operator injection in the login body', async () => {
    const res = await app
      .http()
      .post('/auth/login')
      .send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
  });
});

describe('refresh token rotation', () => {
  it('rotates on every refresh and detects reuse of an old token', async () => {
    const user = await registerUser(app.url);
    const first = user.cookie;

    const refreshed = await app.http().post('/auth/refresh').set('Cookie', first);
    expect(refreshed.status).toBe(200);
    const second = refreshCookie(refreshed.headers['set-cookie']);
    expect(second).not.toBe(first);

    // Within the grace window an old token means "two tabs raced": retry.
    expect((await app.http().post('/auth/refresh').set('Cookie', first)).status).toBe(409);

    // After it, reuse means the token was stolen: the whole session is revoked.
    await wait(400);
    expect((await app.http().post('/auth/refresh').set('Cookie', first)).status).toBe(401);
    expect((await app.http().post('/auth/refresh').set('Cookie', second)).status).toBe(401);
  });
});

describe('logout and sessions', () => {
  it('logout revokes the access token and the session', async () => {
    const user = await registerUser(app.url);
    const res = await app
      .http()
      .post('/auth/logout')
      .set(auth(user.token))
      .set('Cookie', user.cookie);
    expect(res.status).toBe(204);
    expect((await app.http().get('/auth/me').set(auth(user.token))).status).toBe(401);
    expect((await app.http().post('/auth/refresh').set('Cookie', user.cookie)).status).toBe(401);
  });

  it('lists sessions and revokes another device', async () => {
    const user = await registerUser(app.url);
    const phone = await app
      .http()
      .post('/auth/login')
      .send({ email: user.email, password: PASSWORD });
    const phoneCookie = refreshCookie(phone.headers['set-cookie']);

    const list = await app
      .http()
      .get('/auth/sessions')
      .set(auth(user.token))
      .set('Cookie', user.cookie);
    expect(list.body).toHaveLength(2);
    const other = list.body.find((s: { current: boolean }) => !s.current);

    expect(
      (await app.http().delete(`/auth/sessions/${other.id}`).set(auth(user.token))).status,
    ).toBe(204);
    expect((await app.http().post('/auth/refresh').set('Cookie', phoneCookie)).status).toBe(401);
  });

  it('logout-all kills access tokens and disconnects live sockets', async () => {
    const user = await registerUser(app.url);
    const socket = await connectSocket(app.url, user.token);
    const disconnected = new Promise((resolve) => socket.on('disconnect', resolve));

    expect((await app.http().post('/auth/logout-all').set(auth(user.token))).status).toBe(204);
    await disconnected;
    expect((await app.http().get('/auth/me').set(auth(user.token))).status).toBe(401);
    await expect(connectSocket(app.url, user.token)).rejects.toThrow();
  });
});

describe('password reset', () => {
  it('replies the same for known and unknown emails (no account enumeration)', async () => {
    const user = await registerUser(app.url);
    const known = await app.http().post('/auth/forgot-password').send({ email: user.email });
    const unknown = await app
      .http()
      .post('/auth/forgot-password')
      .send({ email: 'ghost@test.local' });
    expect(known.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
    await wait(200);
    expect(app.mailsTo(user.email)).toHaveLength(1);
    expect(app.mailsTo('ghost@test.local')).toHaveLength(0);
  });

  it('resets once, logs out old sessions, and swaps the password', async () => {
    const user = await registerUser(app.url);
    await app.http().post('/auth/forgot-password').send({ email: user.email });
    await wait(200);
    const token = app.mailsTo(user.email)[0]?.match(/token=([\w-]+)/)?.[1];
    expect(token).toBeDefined();

    const reset = () =>
      request(app.url).post('/auth/reset-password').send({ token, password: 'brand-new-pass-9' });
    expect((await reset()).status).toBe(200);
    expect((await reset()).status).toBe(400); // single use

    expect((await app.http().post('/auth/refresh').set('Cookie', user.cookie)).status).toBe(401);
    expect(
      (await app.http().post('/auth/login').send({ email: user.email, password: PASSWORD })).status,
    ).toBe(401);
    expect(
      (
        await app
          .http()
          .post('/auth/login')
          .send({ email: user.email, password: 'brand-new-pass-9' })
      ).status,
    ).toBe(200);
  });
});
