import { createTokenBucket } from '../../src/socket/rateLimiter';

describe('token bucket rate limiter', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('allows a burst up to capacity, then rejects', () => {
    const bucket = createTokenBucket(3, 1);
    expect([1, 2, 3, 4].map(() => bucket.tryRemove())).toEqual([true, true, true, false]);
  });

  it('refills at the configured rate', () => {
    const bucket = createTokenBucket(2, 2); // 2 tokens per second
    bucket.tryRemove();
    bucket.tryRemove();
    expect(bucket.tryRemove()).toBe(false);

    jest.advanceTimersByTime(500); // half a second = 1 token
    expect(bucket.tryRemove()).toBe(true);
    expect(bucket.tryRemove()).toBe(false);
  });

  it('never refills above capacity', () => {
    const bucket = createTokenBucket(2, 10);
    jest.advanceTimersByTime(60_000);
    expect([1, 2, 3].map(() => bucket.tryRemove())).toEqual([true, true, false]);
  });
});
