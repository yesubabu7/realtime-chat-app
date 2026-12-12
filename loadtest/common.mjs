// Shared helpers for the load tests. Target: the nginx front door.
export const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
export const API = `${BASE}/api`;
const PASSWORD = `load-${Date.now()}-Aa1!`;
const run = Date.now().toString(36);

export const registerUser = async (i) => {
  const username = `load_${run}_${i}`;
  const res = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, email: `${username}@load.test`, password: PASSWORD }),
  });
  if (res.status !== 201) throw new Error(`register ${res.status}: ${await res.text()}`);
  const body = await res.json();
  return { id: body.user.id, token: body.accessToken };
};

export const api = async (token, method, path, body) => {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path} ${res.status}: ${await res.text()}`);
  return res.status === 204 ? undefined : res.json();
};

export const percentile = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : NaN;

// Registers users a few at a time (bcrypt makes registration deliberately slow).
export const registerMany = async (count, parallel = 10) => {
  const users = [];
  for (let i = 0; i < count; i += parallel) {
    const batch = Array.from({ length: Math.min(parallel, count - i) }, (_, j) =>
      registerUser(i + j),
    );
    users.push(...(await Promise.all(batch)));
  }
  return users;
};
