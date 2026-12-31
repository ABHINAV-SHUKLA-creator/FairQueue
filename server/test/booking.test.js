import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
process.env.DATA_FILE = path.join(os.tmpdir(), `fairqueue-test-${process.pid}.json`);
process.env.HOLD_SECONDS = '2';
process.env.TOKEN_SECRET = 'test-secret-for-fairqueue';
const { Store } = await import('../src/services/store.service.js');
const { BookingService } = await import('../src/services/booking.service.js');
const { verifyQueueToken, createQueueToken } = await import('../src/services/token.service.js');
let store, service;
const journeyId = 'JNY-IND-BPL-001';
const join = (userId, extra={}) => service.join({ journeyId, userId, displayName:userId, userAgent:'Mozilla/5.0 test browser', ...extra });
before(async () => { store = await new Store().init(); service = new BookingService(store); });
beforeEach(async () => { await store.reset(); });
test('health data is seeded with a journey and ten seats', () => {
  const s=store.snapshot(); assert.equal(s.journeys.length,1); assert.equal(s.seats.length,10); assert.ok(s.seats.every(x=>x.status==='AVAILABLE'));
});
test('first ten users receive unique temporary holds; the eleventh waits', async () => {
  const results=[]; for(let i=0;i<11;i++) results.push(await join(`user-${i}`));
  const s=store.snapshot(); assert.equal(s.seats.filter(x=>x.status==='HELD').length,10); assert.equal(s.queueEntries.filter(x=>x.status==='WAITING').length,1);
  assert.equal(new Set(s.bookings.map(x=>x.seatId)).size,10); assert.equal(results[10].entry.status,'WAITING');
});
test('concurrent joins never allocate the same seat', async () => {
  const results=await Promise.all(Array.from({length:40},(_,i)=>join(`parallel-${i}`)));
  const s=store.snapshot(); const allocated=s.bookings.map(x=>x.seatId); assert.equal(allocated.length,10); assert.equal(new Set(allocated).size,10); assert.equal(s.queueEntries.filter(x=>x.status==='WAITING').length,30); assert.equal(results.length,40);
});
test('duplicate join reuses the original queue entry and does not consume another seat', async () => {
  const first=await join('same-user'); const second=await join('same-user'); assert.equal(second.reused,true); assert.equal(second.entry.id,first.entry.id); assert.equal(store.snapshot().bookings.length,1);
});
test('signed queue tokens are bound to both entry and user', () => {
  const token=createQueueToken('entry-1','user-1'); assert.equal(verifyQueueToken(token,'entry-1','user-1'),true); assert.equal(verifyQueueToken(token,'entry-2','user-1'),false); assert.equal(verifyQueueToken(token,'entry-1','user-2'),false); assert.equal(verifyQueueToken(`${token}x`,'entry-1','user-1'),false);
});
test('automation-like request is challenged and event is recorded', async () => {
  await assert.rejects(join('normal-user',{userAgent:'HeadlessChrome'}),e=>e.code==='VERIFICATION_REQUIRED');
  assert.equal(store.snapshot().fraudEvents.length,1);
});
test('challenge can be passed with demo verification code', async () => {
  const result=await join('normal-user',{userAgent:'HeadlessChrome',verificationCode:'FAIRQUEUE'}); assert.equal(result.entry.status,'ADMITTED');
});
test('purchase limit prevents a second active ticket for one account', async () => {
  const r=await join('limit-user');
  await service.pay({bookingId:r.booking.id,userId:'limit-user',outcome:'SUCCESS',idempotencyKey:'limit-confirm-key'});
  await store.mutate(s=>{ s.queueEntries=s.queueEntries.filter(e=>e.userId!=='limit-user'); });
  await assert.rejects(join('limit-user'),e=>e.code==='PURCHASE_LIMIT_REACHED');
});
test('successful payment confirms booking and permanently occupies seat', async () => {
  const r=await join('payer'); const b=await service.pay({bookingId:r.booking.id,userId:'payer',outcome:'SUCCESS',idempotencyKey:'success-key-001'});
  assert.equal(b.status,'CONFIRMED'); assert.equal(store.snapshot().seats.find(x=>x.id===b.seatId).status,'BOOKED');
});
test('failed payment releases seat and admits the next FIFO user', async () => {
  const a=await join('first'); for(let i=0;i<9;i++) await join(`filler-${i}`); const waiting=await join('next'); assert.equal(waiting.entry.status,'WAITING');
  await service.pay({bookingId:a.booking.id,userId:'first',outcome:'FAILURE',idempotencyKey:'failure-key-001'});
  const s=store.snapshot(); const next=s.queueEntries.find(x=>x.userId==='next'); assert.equal(next.status,'ADMITTED'); assert.ok(next.bookingId);
});
test('expired hold is released and next user is admitted', async () => {
  const a=await join('expiry-first'); for(let i=0;i<9;i++) await join(`expiry-fill-${i}`); await join('expiry-next');
  await store.mutate(s=>{ const b=s.bookings.find(x=>x.userId==='expiry-first'); b.expiresAt=new Date(Date.now()-1000).toISOString(); });
  await service.expireAndDispatch(); const s=store.snapshot(); assert.equal(s.bookings.find(x=>x.userId==='expiry-first').status,'EXPIRED'); assert.equal(s.queueEntries.find(x=>x.userId==='expiry-next').status,'ADMITTED');
});
test('confirmed booking can be cancelled and inventory is returned', async () => {
  const r=await join('canceller'); await service.pay({bookingId:r.booking.id,userId:'canceller',outcome:'SUCCESS',idempotencyKey:'cancel-test-key'}); const cancelled=await service.cancel({bookingId:r.booking.id,userId:'canceller'}); assert.equal(cancelled.status,'CANCELLED'); assert.equal(store.snapshot().seats.find(x=>x.id===cancelled.seatId).status,'AVAILABLE');
});
test('cannot pay for another user booking', async () => {
  const r=await join('owner'); await assert.rejects(service.pay({bookingId:r.booking.id,userId:'intruder',outcome:'SUCCESS',idempotencyKey:'intruder-key'}),e=>e.code==='BOOKING_NOT_FOUND');
});
test('invalid payment outcome and missing idempotency key are rejected', async () => {
  const r=await join('validation'); await assert.rejects(service.pay({bookingId:r.booking.id,userId:'validation',outcome:'MAYBE',idempotencyKey:'valid-key'}),e=>e.code==='INVALID_PAYMENT_OUTCOME'); await assert.rejects(service.pay({bookingId:r.booking.id,userId:'validation',outcome:'SUCCESS'}),e=>e.code==='IDEMPOTENCY_KEY_REQUIRED');
});
test('metrics reconcile inventory totals', async () => {
  await join('metric-user'); const m=service.metrics(); assert.equal(m.inventory.total,m.inventory.available+m.inventory.held+m.inventory.booked); assert.equal(m.inventory.held,1);
});
test('user may rejoin after a failed payment with a fresh queue sequence', async () => {
  const first=await join('retry-user'); await service.pay({bookingId:first.booking.id,userId:'retry-user',outcome:'FAILURE',idempotencyKey:'retry-fail-key'});
  const second=await join('retry-user'); assert.notEqual(second.entry.id,first.entry.id); assert.ok(second.entry.sequence>first.entry.sequence);
});
test('expired entry can rejoin after inventory is released', async () => {
  const first=await join('expired-rejoin'); await store.mutate(s=>{const b=s.bookings.find(x=>x.id===first.booking.id);b.expiresAt=new Date(Date.now()-1000).toISOString();}); await service.expireAndDispatch();
  const second=await join('expired-rejoin'); assert.notEqual(second.entry.id,first.entry.id);
});
