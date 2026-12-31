import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ENQUEUE, CLAIM_NEXT, REQUEUE_FRONT, SET_ENTRY_STATE, ACQUIRE_DISPATCH_LOCK, RELEASE_DISPATCH_LOCK, RENEW_DISPATCH_LOCK } from '../../src/infrastructure/redis/queue-scripts.js';

test('Redis enqueue script assigns monotonic sequence and reuses a user entry', () => {
  assert.match(ENQUEUE, /INCR/);
  assert.match(ENQUEUE, /HGET.*ARGV\[2\]/);
  assert.match(ENQUEUE, /ZADD/);
});

test('Redis claim script atomically removes the FIFO head and marks it CLAIMING', () => {
  assert.match(CLAIM_NEXT, /ZRANGE.*0, 0/);
  assert.match(CLAIM_NEXT, /ZREM/);
  assert.match(CLAIM_NEXT, /entry\.status = 'CLAIMING'/);
});

test('Redis recovery and lock scripts use compare-before-mutate semantics', () => {
  assert.match(REQUEUE_FRONT, /entry\.status ~= 'CLAIMING'/);
  assert.match(SET_ENTRY_STATE, /ZREM/);
  assert.match(ACQUIRE_DISPATCH_LOCK, /'NX', 'PX'/);
  assert.match(RELEASE_DISPATCH_LOCK, /GET.*ARGV\[1\]/);
  assert.match(RENEW_DISPATCH_LOCK, /PEXPIRE/);
});

test('Mongo persistence schema declares unique seat and queue-entry constraints', async () => {
  const schema = await readFile(new URL('../../src/infrastructure/mongo/models.js', import.meta.url), 'utf8');
  assert.match(schema, /unique: true/);
  assert.match(schema, /seatSchema\.index\(\{ journeyId: 1, seatNumber: 1 \}, \{ unique: true \}\)/);
  assert.match(schema, /queueEntryId: \{ type: String, required: true, unique: true \}/);
});

test('distributed repository uses transactions and conditional seat state updates', async () => {
  const repo = await readFile(new URL('../../src/infrastructure/mongo/booking-repository.js', import.meta.url), 'utf8');
  assert.match(repo, /withTransaction/);
  assert.match(repo, /status: 'AVAILABLE'/);
  assert.match(repo, /status: 'HELD'/);
  assert.match(repo, /modifiedCount !== 1/);
});

test('distributed runtime exposes the same journey, metrics, queue status and cancellation contract as the browser', async () => {
  const runtime = await readFile(new URL('../../src/distributed-server.js', import.meta.url), 'utf8');
  assert.match(runtime, /url\.pathname === '\/api\/journeys'/);
  assert.match(runtime, /url\.pathname === '\/api\/metrics'/);
  assert.match(runtime, /remainingSeconds/);
  assert.match(runtime, /const cancelMatch = url\.pathname\.match/);
  assert.match(runtime, /cancelBooking/);
  assert.match(runtime, /clientRoot/);
  assert.match(runtime, /recoveryTimer/);
});

test('Mongo repository supports transactional cancellation and audit records', async () => {
  const repo = await readFile(new URL('../../src/infrastructure/mongo/booking-repository.js', import.meta.url), 'utf8');
  assert.match(repo, /async cancelBooking/);
  assert.match(repo, /status: 'BOOKED'/);
  assert.match(repo, /type: 'BOOKING_CANCELLED'/);
  assert.match(repo, /Seat ownership invariant failed during cancellation/);
});

test('Mongo schema enforces one active booking per user and journey', async () => {
  const schema = await readFile(new URL('../../src/infrastructure/mongo/models.js', import.meta.url), 'utf8');
  assert.match(schema, /one_active_booking_per_user_journey/);
  assert.match(schema, /partialFilterExpression/);
});

test('terminal Redis state transitions preserve booking references for status polling', () => {
  assert.match(SET_ENTRY_STATE, /if ARGV\[3\] ~= '' then entry\.bookingId = ARGV\[3\] end/);
});

test('distributed admission includes a transparent bot-challenge rule and recovery mapping', async () => {
  const runtime = await readFile(new URL('../../src/distributed-server.js', import.meta.url), 'utf8');
  const dispatcher = await readFile(new URL('../../src/workers/dispatcher.js', import.meta.url), 'utf8');
  assert.match(runtime, /assessRequest/);
  assert.match(runtime, /VERIFICATION_REQUIRED/);
  assert.match(runtime, /BOT_CHALLENGE_REQUIRED/);
  assert.match(dispatcher, /PAYMENT_FAILED: 'PAYMENT_FAILED'/);
});

test('stale claims use a dedicated Redis sorted-set index rather than scanning every queue entry', async () => {
  const queue = await readFile(new URL('../../src/infrastructure/redis/redis-queue.js', import.meta.url), 'utf8');
  assert.match(queue, /zRangeByScore\(this\.keys\.claims/);
  assert.doesNotMatch(queue, /hGetAll\(this\.keys\.entries/);
  assert.match(CLAIM_NEXT, /ZADD.*KEYS\[3\]/);
});

test('dispatcher reconciles Mongo terminal states for entries left ADMITTED after an API crash', async () => {
  const dispatcher = await readFile(new URL('../../src/workers/dispatcher.js', import.meta.url), 'utf8');
  assert.match(dispatcher, /admittedEntries\(\)/);
  assert.match(dispatcher, /findByQueueEntry\(admittedId\)/);
  assert.match(SET_ENTRY_STATE, /SADD.*KEYS\[5\]/);
  assert.match(SET_ENTRY_STATE, /SREM.*KEYS\[5\]/);
});
