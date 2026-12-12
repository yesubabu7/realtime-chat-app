import { generateOpaqueToken, sha256 } from '../../src/common/crypto';

describe('tokens', () => {
  it('generates long, URL-safe, unique tokens', () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateOpaqueToken));
    expect(tokens.size).toBe(1000);
    for (const t of tokens) expect(t).toMatch(/^[\w-]{64}$/);
  });

  it('hashes deterministically (stored hash can be looked up)', () => {
    expect(sha256('abc')).toBe(sha256('abc'));
    expect(sha256('abc')).not.toBe(sha256('abd'));
    expect(sha256('abc')).toHaveLength(64);
  });
});
