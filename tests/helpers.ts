import { spawn } from 'child_process';
import net, { type AddressInfo } from 'net';
import path from 'path';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

// Black-box integration testing: start the real server as its own process
// (same entry point as production) on a free port, and talk to it only over
// HTTP and WebSockets. Nothing inside the app is mocked.
// (Running the app inside Jest's sandbox breaks the MongoDB driver's handshake.)
export const startApp = async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: path.resolve(__dirname, '..'),
    // setup-env.ts already put the test databases into process.env.
    env: { ...process.env, PORT: String(port), LOG_LEVEL: 'info' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout!.on('data', (chunk) => (output += chunk));
  child.stderr!.on('data', (chunk) => (output += chunk));

  const url = `http://localhost:${port}`;
  const deadline = Date.now() + 45_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`Server exited during startup:\n${output}`);
    if (Date.now() > deadline) throw new Error(`Server not ready in time:\n${output}`);
    const ready = await fetch(`${url}/ready`).then(
      (r) => r.ok,
      () => false,
    );
    if (ready) break;
    await sleep(250);
  }

  return {
    url,
    http: () => request(url),
    // Emails the dev mailer logged (no SMTP configured in tests).
    mailsTo: (to: string) =>
      output
        .split('\n')
        .filter((line) => line.includes('[dev email]'))
        .map((line) => JSON.parse(line) as { to: string; msg: string })
        .filter((entry) => entry.to === to)
        .map((entry) => entry.msg),
    stop: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
};

let counter = 0;
export const uniqueName = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const PASSWORD = 'correct-horse-battery';

export interface TestUser {
  id: string;
  username: string;
  email: string;
  token: string;
  cookie: string;
}

export const registerUser = async (url: string, prefix = 'user'): Promise<TestUser> => {
  const username = uniqueName(prefix);
  const email = `${username}@test.local`;
  const res = await request(url)
    .post('/auth/register')
    .send({ username, email, password: PASSWORD });
  if (res.status !== 201)
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return {
    id: res.body.user.id,
    username,
    email,
    token: res.body.accessToken,
    cookie: refreshCookie(res.headers['set-cookie']),
  };
};

// The refresh_token=... part of the Set-Cookie header, ready for a Cookie header.
export const refreshCookie = (setCookie: string | string[] | undefined) =>
  ([] as string[])
    .concat(setCookie ?? [])
    .find((c) => c.startsWith('refresh_token='))
    ?.split(';')[0] ?? '';

export const connectSocket = (url: string, token: string) =>
  new Promise<Socket>((resolve, reject) => {
    const socket = io(url, { auth: { token }, transports: ['websocket'], forceNew: true });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });

export const emitAck = <T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  data: unknown,
) => new Promise<T>((resolve) => socket.emit(event, data, resolve));

export const nextEvent = <T = unknown>(socket: Socket, event: string, timeoutMs = 3000) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`No "${event}" within ${timeoutMs}ms`)),
      timeoutMs,
    );
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
