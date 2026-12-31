import { randomUUID } from 'node:crypto';
import { ENQUEUE, CLAIM_NEXT, REQUEUE_FRONT, SET_ENTRY_STATE, ACQUIRE_DISPATCH_LOCK, RELEASE_DISPATCH_LOCK, RENEW_DISPATCH_LOCK } from './queue-scripts.js';

/** Redis is the ordering/coordination layer, never the authority for seat ownership. */
export class RedisQueue {
  constructor(redis, journeyId) {
    this.redis = redis;
    this.journeyId = journeyId;
    this.keys = {
      waiting: `fq:${journeyId}:waiting`,
      claims: `fq:${journeyId}:claims`,
      admitted: `fq:${journeyId}:admitted`,
      sequence: `fq:${journeyId}:sequence`,
      entries: `fq:${journeyId}:entries`,
      userEntries: `fq:${journeyId}:user-entries`,
      lock: `fq:${journeyId}:dispatch-lock`
    };
  }
  async enqueue({ entryId, userId, joinedAt = new Date().toISOString() }) {
    return JSON.parse(await this.redis.eval(ENQUEUE, { keys: [this.keys.waiting, this.keys.sequence, this.keys.entries, this.keys.userEntries], arguments: [entryId, userId, joinedAt] }));
  }
  async claimNext() {
    return this.redis.eval(CLAIM_NEXT, { keys: [this.keys.waiting, this.keys.entries, this.keys.claims], arguments: [new Date().toISOString(), String(Date.now())] });
  }
  async requeue(entryId) {
    return Number(await this.redis.eval(REQUEUE_FRONT, { keys: [this.keys.waiting, this.keys.entries, this.keys.claims], arguments: [entryId] }));
  }
  async mark(entryId, status, bookingId = '') {
    return Number(await this.redis.eval(SET_ENTRY_STATE, { keys: [this.keys.entries, this.keys.waiting, this.keys.userEntries, this.keys.claims, this.keys.admitted], arguments: [entryId, status, bookingId] }));
  }
  async staleClaims(olderThanMs = 30000) {
    const cutoff = Date.now() - olderThanMs;
    return this.redis.zRangeByScore(this.keys.claims, '-inf', String(cutoff));
  }
  async admittedEntries() { return this.redis.sMembers(this.keys.admitted); }
  async getEntry(entryId) {
    const raw = await this.redis.hGet(this.keys.entries, entryId);
    return raw ? JSON.parse(raw) : null;
  }
  async waitingCount() { return this.redis.zCard(this.keys.waiting); }
  async position(entryId) {
    const rank = await this.redis.zRank(this.keys.waiting, entryId);
    return rank === null ? 0 : rank + 1;
  }
  async withDispatchLock(fn, ttlMs = 8000) {
    const token = randomUUID();
    const acquired = await this.redis.eval(ACQUIRE_DISPATCH_LOCK, { keys: [this.keys.lock], arguments: [token, String(ttlMs)] });
    if (!Number(acquired)) return { acquired: false };
    const renewer = setInterval(() => {
      this.redis.eval(RENEW_DISPATCH_LOCK, { keys: [this.keys.lock], arguments: [token, String(ttlMs)] }).catch(() => {});
    }, Math.max(1000, Math.floor(ttlMs / 3)));
    renewer.unref?.();
    try { return { acquired: true, result: await fn() }; }
    finally { clearInterval(renewer); await this.redis.eval(RELEASE_DISPATCH_LOCK, { keys: [this.keys.lock], arguments: [token] }); }
  }
}
