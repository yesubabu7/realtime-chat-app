// HTTP throughput and latency through nginx, for three kinds of endpoint:
//   health        - nginx + Express overhead only
//   conversations - auth + a MongoDB aggregation ($lookup members, last
//                   message, unread counts)
//   messages      - auth + membership check + a Cassandra partition read
// Usage: node loadtest/http.mjs [connections] [seconds]
import autocannon from 'autocannon';
import { API, api, registerMany } from './common.mjs';

const connections = Number(process.argv[2] ?? 50);
const duration = Number(process.argv[3] ?? 15);

const [me, ...others] = await registerMany(6);
// A few conversations with history, so the endpoints do real work.
const groups = [];
for (let g = 0; g < 5; g++) {
  const conv = await api(me.token, 'POST', '/conversations', {
    type: 'group',
    name: `Load ${g}`,
    members: others.map((u) => u.id),
  });
  for (let m = 0; m < 40; m++) {
    await api(me.token, 'POST', `/conversations/${conv._id}/messages`, { text: `message ${m}` });
  }
  groups.push(conv._id);
}

const scenarios = {
  health: { url: `${API}/health` },
  conversations: { url: `${API}/conversations`, headers: { authorization: `Bearer ${me.token}` } },
  messages: {
    url: `${API}/conversations/${groups[0]}/messages?limit=30`,
    headers: { authorization: `Bearer ${me.token}` },
  },
};

const rows = [];
for (const [name, opts] of Object.entries(scenarios)) {
  const result = await autocannon({ ...opts, connections, duration });
  rows.push({
    scenario: name,
    'req/s': Math.round(result.requests.average),
    'p50 ms': result.latency.p50,
    'p90 ms': result.latency.p90,
    'p99 ms': result.latency.p99,
    requests: result.requests.total,
    'non-2xx': result.non2xx,
    errors: result.errors,
  });
}
console.log(`\n${connections} connections, ${duration}s per scenario`);
console.table(rows);
