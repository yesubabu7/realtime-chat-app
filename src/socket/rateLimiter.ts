// Token bucket: the bucket holds up to `capacity` tokens and refills at
// `refillPerSecond`. Each event costs one token; with none left, the event
// is rejected. This allows short bursts (pasting a few lines quickly) but
// caps the sustained rate, so one client cannot flood a group.
//
// Per socket and in memory on purpose: a socket lives on one server, so
// there is nothing to share between instances (unlike the HTTP limiter).
export const createTokenBucket = (capacity: number, refillPerSecond: number) => {
  let tokens = capacity;
  let lastRefill = Date.now();

  return {
    tryRemove(): boolean {
      const now = Date.now();
      tokens = Math.min(capacity, tokens + ((now - lastRefill) / 1000) * refillPerSecond);
      lastRefill = now;
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    },
  };
};
