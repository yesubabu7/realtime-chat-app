// Real-time fan-out: N users in groups of G, each sending a message every
// INTERVAL ms. Measures end-to-end delivery latency (sender emit -> every
// other member's 'message:new') and checks nothing is lost.
// Usage: node loadtest/socket.mjs [users] [groupSize] [seconds] [intervalMs]
import { createRequire } from 'module';
import { api, BASE, percentile, registerMany } from './common.mjs';

const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');

const USERS = Number(process.argv[2] ?? 200);
const GROUP = Number(process.argv[3] ?? 10);
const SECONDS = Number(process.argv[4] ?? 30);
const INTERVAL = Number(process.argv[5] ?? 2000);

console.log(`Registering ${USERS} users...`);
const users = await registerMany(USERS);

const groups = [];
for (let i = 0; i < users.length; i += GROUP) {
  const members = users.slice(i, i + GROUP);
  const conv = await api(members[0].token, 'POST', '/conversations', {
    type: 'group',
    name: `Fanout ${i / GROUP}`,
    members: members.slice(1).map((u) => u.id),
  });
  groups.push({ id: conv._id, members });
}

console.log(`Connecting ${USERS} sockets...`);
const latencies = [];
let delivered = 0;
let failedSends = 0;
const sockets = await Promise.all(
  groups.flatMap((g) =>
    g.members.map(
      (u) =>
        new Promise((resolve, reject) => {
          const s = io(BASE, {
            path: '/api/socket.io',
            transports: ['websocket'],
            auth: { token: u.token },
          });
          s.on('message:new', (m) => {
            if (m.senderId === u.id) return;
            const sentAt = Number(m.text.split('|')[1]);
            latencies.push(Date.now() - sentAt);
            delivered++;
          });
          s.once('connect', () => resolve({ s, g }));
          s.once('connect_error', reject);
        }),
    ),
  ),
);

console.log(`Sending for ${SECONDS}s (1 message / ${INTERVAL}ms / user)...`);
let sent = 0;
const timers = sockets.map(({ s, g }) =>
  // Random start, so users don't all send in the same millisecond.
  setTimeout(() => {
    const send = async () => {
      sent++;
      const ack = await s
        .timeout(10_000)
        .emitWithAck('message:send', { conversationId: g.id, text: `load|${Date.now()}` })
        .catch((err) => ({ error: err.message }));
      if (!ack?.success) failedSends++;
    };
    send();
    s.interval = setInterval(send, INTERVAL);
  }, Math.random() * INTERVAL),
);

await new Promise((r) => setTimeout(r, SECONDS * 1000));
timers.forEach(clearTimeout);
sockets.forEach(({ s }) => clearInterval(s.interval));
await new Promise((r) => setTimeout(r, 3000)); // let in-flight messages arrive
sockets.forEach(({ s }) => s.disconnect());

latencies.sort((a, b) => a - b);
const expected = (sent - failedSends) * (GROUP - 1);
console.table({
  users: USERS,
  'group size': GROUP,
  'messages sent': sent,
  'failed sends': failedSends,
  'msgs/s (in)': Math.round(sent / SECONDS),
  'deliveries/s (out)': Math.round(delivered / SECONDS),
  'delivered / expected': `${delivered} / ${expected}`,
  'p50 ms': percentile(latencies, 50),
  'p95 ms': percentile(latencies, 95),
  'p99 ms': percentile(latencies, 99),
  'max ms': latencies.at(-1),
});
process.exit(0);
