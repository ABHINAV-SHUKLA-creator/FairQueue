import http from 'node:http';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';
import mongoose from 'mongoose';
import { connectMongo } from './infrastructure/mongo/connect.js';
import { Journey, Seat, Booking, AuditEvent } from './infrastructure/mongo/models.js';
import { MongoBookingRepository } from './infrastructure/mongo/booking-repository.js';
import { RedisQueue } from './infrastructure/redis/redis-queue.js';
import { QueueDispatcher, newQueueEntryId } from './workers/dispatcher.js';
import { startExpiryWorker } from './workers/expiry-worker.js';
import { createQueueToken, verifyQueueToken } from './services/token.service.js';
import { assessRequest } from './services/fraud.service.js';

const PORT = Number(process.env.PORT || 4000);
const JOURNEY_ID = process.env.JOURNEY_ID || 'malwa-express-demo';
const HOLD_SECONDS = Number(process.env.HOLD_SECONDS || 60);
const TOKEN_SECRET = process.env.TOKEN_SECRET || '';
if (TOKEN_SECRET.length < 32) throw new Error('TOKEN_SECRET must be at least 32 characters in distributed mode');
if (!Number.isInteger(HOLD_SECONDS) || HOLD_SECONDS < 10 || HOLD_SECONDS > 600) throw new Error('HOLD_SECONDS must be an integer from 10 to 600');

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };
const rateBuckets = new Map();
const joinBuckets = new Map();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = Number(process.env.RATE_LIMIT_MAX || 120);
if (!Number.isInteger(RATE_MAX) || RATE_MAX < 10 || RATE_MAX > 100_000) throw new Error('RATE_LIMIT_MAX must be between 10 and 100000');

await connectMongo();
const redis = createClient({ url: process.env.REDIS_URL || 'redis://localhost:6379' });
redis.on('error', error => console.error('Redis error:', error.message));
await redis.connect();

await Promise.all([Journey.init(), Seat.init(), Booking.init(), AuditEvent.init()]);
try {
  await Journey.updateOne(
    { journeyId: JOURNEY_ID },
    { $setOnInsert: { journeyId: JOURNEY_ID, name: 'Malwa Express — Distributed Demo', trainNumber: '12920', from: 'Indore', to: 'Bhopal', journeyDate: 'Demo date', departure: '08:30', fare: 500 } },
    { upsert: true }
  );
} catch (error) { if (error?.code !== 11000) throw error; }
const seatCount = Number(process.env.DEMO_SEATS || 10);
if (!Number.isInteger(seatCount) || seatCount < 1 || seatCount > 100_000) throw new Error('DEMO_SEATS must be between 1 and 100000');
for (let i = 1; i <= seatCount; i += 1) {
  try {
    await Seat.updateOne(
      { journeyId: JOURNEY_ID, seatNumber: `S${String(i).padStart(3, '0')}` },
      { $setOnInsert: { journeyId: JOURNEY_ID, seatNumber: `S${String(i).padStart(3, '0')}`, status: 'AVAILABLE' } },
      { upsert: true }
    );
  } catch (error) { if (error?.code !== 11000) throw error; }
}

const queue = new RedisQueue(redis, JOURNEY_ID);
const repository = new MongoBookingRepository();
const dispatcher = new QueueDispatcher({ queue, repository, holdSeconds: HOLD_SECONDS });
const stopExpiry = startExpiryWorker(repository, {
  onExpired: async entryIds => {
    for (const entryId of entryIds) await queue.mark(entryId, 'EXPIRED', '');
    await dispatcher.dispatch();
  }
});

function send(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extraHeaders });
  res.end(JSON.stringify(payload));
}
async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) { const error = new Error('BODY_TOO_LARGE'); error.status = 413; throw error; }
  }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { const error = new Error('INVALID_JSON'); error.status = 400; throw error; }
}
function authorized(req, entryId, userId) {
  return typeof userId === 'string' && verifyQueueToken(req.headers['x-queue-token'], entryId, userId);
}
function rateLimit(req, res) {
  // Local demonstrator only. Production deployments must use a shared Redis limiter and a trusted proxy policy.
  const forwarded = process.env.TRUST_PROXY === 'true' ? req.headers['x-forwarded-for']?.split(',')[0]?.trim() : '';
  const key = forwarded || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) bucket = { startedAt: now, count: 0 };
  bucket.count += 1;
  rateBuckets.set(key, bucket);
  if (rateBuckets.size > 10_000) for (const [ip, value] of rateBuckets) if (now - value.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(ip);
  if (bucket.count <= RATE_MAX) return true;
  send(res, 429, { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Please retry shortly.' } }, { 'retry-after': '60' });
  return false;
}
function safeUserId(value) { return typeof value === 'string' && value.trim().length >= 3 && value.trim().length <= 120 && !/[\u0000-\u001f]/.test(value); }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-origin': process.env.ALLOWED_ORIGIN || '*', 'access-control-allow-headers': 'content-type,x-queue-token', 'access-control-allow-methods': 'GET,POST,OPTIONS' });
      return res.end();
    }
    if (!rateLimit(req, res)) return;

    if (req.method === 'GET' && url.pathname === '/api/health') {
      const [redisStatus, mongoStatus] = await Promise.all([redis.ping(), Promise.resolve(mongoose.connection.readyState)]);
      const healthy = mongoStatus === 1 && redisStatus === 'PONG';
      return send(res, healthy ? 200 : 503, { success: healthy, mode: 'DISTRIBUTED', services: { mongodb: mongoStatus === 1 ? 'connected' : 'disconnected', redis: redisStatus === 'PONG' ? 'connected' : 'disconnected' } });
    }
    if (req.method === 'GET' && url.pathname === '/api/journeys') {
      const journeys = await Journey.find({ journeyId: JOURNEY_ID }).lean();
      return send(res, 200, { success: true, data: journeys.map(j => ({ id: j.journeyId, trainName: j.name, trainNumber: j.trainNumber, from: j.from, to: j.to, journeyDate: j.journeyDate, departure: j.departure, fare: j.fare })) });
    }
    if (req.method === 'GET' && url.pathname === '/api/metrics') {
      const metrics = await repository.metrics(JOURNEY_ID);
      metrics.queue.waiting = await queue.waitingCount();
      return send(res, 200, { success: true, data: metrics });
    }
    if (req.method === 'POST' && url.pathname === '/api/queue/join') {
      const data = await readBody(req);
      const userId = typeof data.userId === 'string' ? data.userId.trim() : '';
      if (!safeUserId(userId)) return send(res, 400, { success: false, error: { code: 'VALID_USER_ID_REQUIRED', message: 'Use a demo account ID between 3 and 120 characters.' } });
      if (data.journeyId && data.journeyId !== JOURNEY_ID) return send(res, 404, { success: false, error: { code: 'JOURNEY_NOT_FOUND', message: 'Journey not found.' } });
      const ip = (process.env.TRUST_PROXY === 'true' ? req.headers['x-forwarded-for']?.split(',')[0]?.trim() : '') || req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      let joinBucket = joinBuckets.get(ip);
      if (!joinBucket || now - joinBucket.startedAt >= RATE_WINDOW_MS) joinBucket = { startedAt: now, count: 0 };
      joinBucket.count += 1;
      joinBuckets.set(ip, joinBucket);
      if (joinBuckets.size > 10_000) for (const [address, value] of joinBuckets) if (now - value.startedAt >= RATE_WINDOW_MS) joinBuckets.delete(address);
      const risk = assessRequest({ userAgent: req.headers['user-agent'] || '', recentRequests: joinBucket.count, userId });
      if (risk.action === 'CHALLENGE' && data.verificationCode !== 'FAIRQUEUE') {
        await AuditEvent.create([{ eventId: randomUUID(), type: 'BOT_CHALLENGE_REQUIRED', journeyId: JOURNEY_ID, userId, payload: { score: risk.score, signals: risk.signals } }]);
        return send(res, 403, { success: false, error: { code: 'VERIFICATION_REQUIRED', message: 'Additional demo verification required. Enter FAIRQUEUE.', details: { riskScore: risk.score, signals: risk.signals } } });
      }
      if (risk.action === 'CHALLENGE') await AuditEvent.create([{ eventId: randomUUID(), type: 'BOT_CHALLENGE_PASSED', journeyId: JOURNEY_ID, userId, payload: { score: risk.score, signals: risk.signals } }]);
      const entryId = newQueueEntryId();
      const enqueued = await queue.enqueue({ entryId, userId });
      const token = createQueueToken(enqueued.entryId, userId);
      if (!enqueued.reused) await dispatcher.dispatch();
      const entry = await queue.getEntry(enqueued.entryId);
      return send(res, enqueued.reused ? 200 : 201, { success: true, data: { reused: enqueued.reused, entry: { id: enqueued.entryId, userId, ...entry }, token } });
    }
    const statusMatch = url.pathname.match(/^\/api\/queue\/([^/]+)$/);
    if (req.method === 'GET' && statusMatch) {
      const entryId = statusMatch[1];
      const userId = url.searchParams.get('userId');
      if (!userId || !authorized(req, entryId, userId)) return send(res, 401, { success: false, error: { code: 'INVALID_QUEUE_TOKEN', message: 'A valid queue token is required.' } });
      const entry = await queue.getEntry(entryId);
      if (!entry || entry.userId !== userId) return send(res, 404, { success: false, error: { code: 'ENTRY_NOT_FOUND', message: 'Queue entry not found.' } });
      const booking = entry.bookingId ? await repository.getBooking(entry.bookingId, userId) : null;
      const position = await queue.position(entryId);
      const remainingSeconds = booking?.status === 'PAYMENT_PENDING' ? Math.max(0, Math.ceil((new Date(booking.expiresAt).getTime() - Date.now()) / 1000)) : 0;
      return send(res, 200, { success: true, data: { entry: { id: entryId, userId, status: entry.status, sequence: entry.sequence }, position, booking: booking ? { id: booking.bookingId, status: booking.status, seatId: booking.seatNumber, amount: booking.amount, expiresAt: booking.expiresAt } : null, remainingSeconds } });
    }
    const payMatch = url.pathname.match(/^\/api\/bookings\/([^/]+)\/pay$/);
    if (req.method === 'POST' && payMatch) {
      const data = await readBody(req);
      if (!data.entryId || !safeUserId(data.userId) || !authorized(req, data.entryId, data.userId)) return send(res, 401, { success: false, error: { code: 'INVALID_QUEUE_TOKEN', message: 'A valid queue token is required.' } });
      if (!['SUCCESS', 'FAILURE'].includes(data.outcome) || typeof data.idempotencyKey !== 'string' || data.idempotencyKey.length < 8 || data.idempotencyKey.length > 200) return send(res, 400, { success: false, error: { code: 'INVALID_PAYMENT_REQUEST', message: 'Invalid simulated payment request.' } });
      const entry = await queue.getEntry(data.entryId);
      if (!entry || entry.userId !== data.userId || entry.bookingId !== payMatch[1]) return send(res, 404, { success: false, error: { code: 'BOOKING_NOT_FOUND', message: 'Booking not found for this queue entry.' } });
      const settled = await repository.settlePayment({ bookingId: payMatch[1], userId: data.userId, outcome: data.outcome, idempotencyKey: data.idempotencyKey });
      if (settled.kind === 'SETTLED' || settled.kind === 'REPLAY' || settled.kind === 'EXPIRED') {
        const state = settled.booking.status === 'CONFIRMED' ? 'BOOKED' : settled.booking.status === 'EXPIRED' ? 'EXPIRED' : 'PAYMENT_FAILED';
        await queue.mark(data.entryId, state, payMatch[1]);
        await dispatcher.dispatch();
        return send(res, settled.kind === 'EXPIRED' ? 409 : 200, { success: settled.kind !== 'EXPIRED', data: settled });
      }
      return send(res, settled.kind === 'NOT_FOUND' ? 404 : 409, { success: false, error: { code: settled.kind, message: 'The booking cannot be settled in its current state.' } });
    }
    const cancelMatch = url.pathname.match(/^\/api\/bookings\/([^/]+)\/cancel$/);
    if (req.method === 'POST' && cancelMatch) {
      const data = await readBody(req);
      if (!data.entryId || !safeUserId(data.userId) || !authorized(req, data.entryId, data.userId)) return send(res, 401, { success: false, error: { code: 'INVALID_QUEUE_TOKEN', message: 'A valid queue token is required.' } });
      const entry = await queue.getEntry(data.entryId);
      if (!entry || entry.userId !== data.userId || entry.bookingId !== cancelMatch[1]) return send(res, 404, { success: false, error: { code: 'BOOKING_NOT_FOUND', message: 'Booking not found for this queue entry.' } });
      const result = await repository.cancelBooking({ bookingId: cancelMatch[1], userId: data.userId });
      if (result.kind === 'CANCELLED' || result.kind === 'REPLAY') {
        await queue.mark(data.entryId, 'CANCELLED', cancelMatch[1]);
        await dispatcher.dispatch();
        return send(res, 200, { success: true, data: result });
      }
      return send(res, result.kind === 'NOT_FOUND' ? 404 : 409, { success: false, error: { code: result.kind, message: 'This booking cannot be cancelled.' } });
    }
    if (req.method === 'POST' && url.pathname === '/api/demo/reset') {
      return send(res, 403, { success: false, error: { code: 'RESET_DISABLED', message: 'Distributed reset is intentionally disabled. Use disposable Docker volumes for a clean demo.' } });
    }

    if (url.pathname.startsWith('/api/')) return send(res, 404, { success: false, error: { code: 'ROUTE_NOT_FOUND', message: 'API route not found.' } });
    const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const file = path.resolve(clientRoot, `.${requested}`);
    if (!file.startsWith(clientRoot + path.sep) && file !== path.join(clientRoot, 'index.html')) return send(res, 403, { success: false, error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    const content = await fs.readFile(file);
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
    return res.end(content);
  } catch (error) {
    const status = error.status || (error.message === 'BODY_TOO_LARGE' ? 413 : error.message === 'INVALID_JSON' ? 400 : 500);
    if (status >= 500) console.error(error);
    return send(res, status, { success: false, error: { code: error.code || error.message || 'INTERNAL_ERROR', message: status >= 500 ? 'An internal server error occurred.' : error.message } });
  }
});

server.listen(PORT, () => console.log(`FairQueue DISTRIBUTED runtime listening at http://localhost:${PORT}`));
const recoveryTimer = setInterval(() => dispatcher.dispatch().catch(error => console.error('Dispatcher recovery error:', error.message)), 5000);
recoveryTimer.unref();
async function shutdown() {
  stopExpiry();
  clearInterval(recoveryTimer);
  server.close();
  await redis.quit().catch(() => {});
  await mongoose.disconnect().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
