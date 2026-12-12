import sharp from 'sharp';
import { auth, registerUser, startApp, type TestUser } from '../helpers';

let app: Awaited<ReturnType<typeof startApp>>;
let owner: TestUser, friend: TestUser, outsider: TestUser;
let chatId: string;

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#3366ff' } })
    .png()
    .toBuffer();

beforeAll(async () => {
  app = await startApp();
  [owner, friend, outsider] = await Promise.all(
    ['up', 'fr', 'ou'].map((p) => registerUser(app.url, p)),
  );
  const res = await app
    .http()
    .post('/conversations')
    .set(auth(owner.token))
    .send({ type: 'direct', members: [friend.id] });
  chatId = res.body._id;
});
afterAll(() => app.stop());

const upload = (user: TestUser, file: Buffer, name: string, contentType: string) =>
  app
    .http()
    .post(`/conversations/${chatId}/attachments`)
    .set(auth(user.token))
    .attach('file', file, { filename: name, contentType });

describe('attachments', () => {
  it('stores an image, makes a thumbnail in a worker thread, and returns signed URLs', async () => {
    const res = await upload(owner, await png(1200, 800), 'photo.png', 'image/png');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ width: 1200, height: 800, mimeType: 'image/png' });

    const thumb = await app.http().get(res.body.thumbnailUrl).buffer(true);
    expect(thumb.status).toBe(200);
    const meta = await sharp(thumb.body).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 400 });
  });

  it('refuses forged or expired links', async () => {
    const res = await upload(owner, await png(10, 10), 'a.png', 'image/png');
    const forged = res.body.url.replace(/sig=[^&]+/, 'sig=forged');
    const expired = res.body.url.replace(/expires=\d+/, 'expires=1000');
    expect((await app.http().get(forged)).status).toBe(403);
    expect((await app.http().get(expired)).status).toBe(403);
  });

  it('checks type, content, size and membership', async () => {
    expect((await upload(owner, Buffer.from('<script>'), 'x.html', 'text/html')).status).toBe(400);
    expect((await upload(owner, Buffer.from('not a png'), 'fake.png', 'image/png')).status).toBe(
      400,
    );
    expect(
      (await upload(owner, Buffer.alloc(11 * 1024 * 1024), 'big.pdf', 'application/pdf')).status,
    ).toBe(413);
    expect([403, 404]).toContain(
      (await upload(outsider, await png(10, 10), 'x.png', 'image/png')).status,
    );
  });

  it('an attachment can be sent once, by its uploader', async () => {
    const { body } = await upload(owner, await png(20, 20), 'once.png', 'image/png');
    const send = (user: TestUser) =>
      app
        .http()
        .post(`/conversations/${chatId}/messages`)
        .set(auth(user.token))
        .send({ attachmentId: body.uploadId });

    expect((await send(friend)).status).toBe(400); // not the uploader
    const sent = await send(owner);
    expect(sent.status).toBe(201);
    expect(sent.body.attachment.uploadId).toBe(body.uploadId);
    expect((await send(owner)).status).toBe(400); // already used
  });
});

describe('avatars', () => {
  it('crops to a 256px square and shows in the profile', async () => {
    const res = await app
      .http()
      .post('/users/me/avatar')
      .set(auth(owner.token))
      .attach('avatar', await png(600, 300), { filename: 'me.png', contentType: 'image/png' });
    expect(res.status).toBe(201);

    const image = await app.http().get(res.body.avatarUrl).buffer(true);
    expect(await sharp(image.body).metadata()).toMatchObject({ width: 256, height: 256 });

    const profile = await app.http().get(`/users/${owner.id}`).set(auth(friend.token));
    expect(profile.body).toMatchObject({ avatarUrl: res.body.avatarUrl });
    expect(profile.body).not.toHaveProperty('email');
  });
});
