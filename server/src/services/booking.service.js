import { config } from '../config/config.js';
import { AppError } from '../domain/errors.js';
import { makeId } from './store.service.js';

export class BookingService {
  constructor(store) { this.store = store; }
  async join({ journeyId, userId, displayName, userAgent, recentRequests, verificationCode }) {
    return this.store.mutate((s) => {
      const journey = s.journeys.find(x => x.id === journeyId);
      if (!journey) throw new AppError(404, 'JOURNEY_NOT_FOUND', 'Journey not found.');
      const existing = s.queueEntries.find(x => x.journeyId === journeyId && x.userId === userId && !['LEFT','CANCELLED','EXPIRED','PAYMENT_FAILED'].includes(x.status));
      if (existing) return { entry: existing, booking: s.bookings.find(b => b.id === existing.bookingId) || null, reused: true };
      const risk = assessRequest({ userAgent, recentRequests, userId });
      if (risk.action === 'CHALLENGE' && verificationCode !== 'FAIRQUEUE') {
        s.fraudEvents.push({ id: makeId('FRAUD'), journeyId, userId, ...risk, createdAt: new Date().toISOString(), status: 'CHALLENGE_REQUIRED' });
        throw new AppError(403, 'VERIFICATION_REQUIRED', 'Additional verification is required. For this local demo, enter FAIRQUEUE.', { riskScore: risk.score, signals: risk.signals });
      }
      const activeCount = s.bookings.filter(b => b.userId === userId && b.journeyId === journeyId && ['PAYMENT_PENDING','CONFIRMED'].includes(b.status)).length;
      if (activeCount >= config.maxTicketsPerUser) throw new AppError(409, 'PURCHASE_LIMIT_REACHED', `Maximum ${config.maxTicketsPerUser} active tickets per user for this journey.`);
      const entry = { id: makeId('Q'), journeyId, userId, displayName: String(displayName || 'Passenger').slice(0, 60), sequence: s.meta.nextSequence++, status: 'WAITING', joinedAt: new Date().toISOString(), bookingId: null, riskScore: risk.score };
      s.queueEntries.push(entry);
      s.auditLogs.push({ id: makeId('AUDIT'), type: 'QUEUE_JOINED', userId, journeyId, entryId: entry.id, at: new Date().toISOString() });
      this.#dispatch(s, journeyId);
      return { entry, booking: s.bookings.find(b => b.id === entry.bookingId) || null, reused: false };
    });
  }
  #dispatch(s, journeyId) {
    const now = Date.now();
    const freeSeats = s.seats.filter(x => x.journeyId === journeyId && x.status === 'AVAILABLE');
    const waiting = s.queueEntries.filter(x => x.journeyId === journeyId && x.status === 'WAITING').sort((a,b) => a.sequence - b.sequence);
    while (freeSeats.length && waiting.length) {
      const seat = freeSeats.shift(); const entry = waiting.shift();
      const bookingId = makeId('B'); const expiresAt = new Date(now + config.holdSeconds * 1000).toISOString();
      const booking = { id: bookingId, journeyId, userId: entry.userId, queueEntryId: entry.id, seatId: seat.id, status: 'PAYMENT_PENDING', paymentStatus: 'PENDING', amount: s.journeys.find(j => j.id === journeyId).fare, createdAt: new Date(now).toISOString(), expiresAt, paymentReference: null };
      s.bookings.push(booking); seat.status = 'HELD'; seat.bookingId = bookingId; seat.holdExpiresAt = expiresAt;
      entry.status = 'ADMITTED'; entry.bookingId = bookingId; entry.admittedAt = new Date(now).toISOString();
      s.auditLogs.push({ id: makeId('AUDIT'), type: 'SEAT_HELD', userId: entry.userId, journeyId, bookingId, seatId: seat.id, at: new Date(now).toISOString() });
    }
  }
  async pay({ bookingId, userId, outcome, idempotencyKey }) {
    if (!['SUCCESS','FAILURE'].includes(outcome)) throw new AppError(400, 'INVALID_PAYMENT_OUTCOME', 'Outcome must be SUCCESS or FAILURE.');
    if (!idempotencyKey || idempotencyKey.length < 8) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Provide an idempotency key of at least 8 characters.');
    return this.store.mutate((s) => {
      const b = s.bookings.find(x => x.id === bookingId && x.userId === userId);
      if (!b) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found for this user.');
      if (b.paymentReference === idempotencyKey) return b;
      if (b.status === 'CONFIRMED') return b;
      if (b.status !== 'PAYMENT_PENDING') throw new AppError(409, 'BOOKING_NOT_PAYABLE', `Booking is ${b.status}.`);
      if (Date.now() >= Date.parse(b.expiresAt)) {
        this.#expireOne(s, b); this.#dispatch(s, b.journeyId);
        throw new AppError(409, 'HOLD_EXPIRED', 'The reservation hold has expired.');
      }
      b.paymentReference = idempotencyKey;
      if (outcome === 'SUCCESS') {
        b.status = 'CONFIRMED'; b.paymentStatus = 'SUCCESS'; b.paidAt = new Date().toISOString();
        const seat = s.seats.find(x => x.id === b.seatId); seat.status = 'BOOKED'; seat.holdExpiresAt = null;
        s.queueEntries.find(x => x.id === b.queueEntryId).status = 'BOOKED';
      } else {
        b.status = 'PAYMENT_FAILED'; b.paymentStatus = 'FAILED';
        const failedEntry = s.queueEntries.find(x => x.id === b.queueEntryId); if (failedEntry) failedEntry.status = 'PAYMENT_FAILED';
        this.#release(s, b); this.#dispatch(s, b.journeyId);
      }
      s.auditLogs.push({ id: makeId('AUDIT'), type: `PAYMENT_${outcome}`, userId, bookingId, at: new Date().toISOString() });
      return b;
    });
  }
  #release(s, booking) {
    const seat = s.seats.find(x => x.id === booking.seatId);
    if (seat && seat.bookingId === booking.id && seat.status === 'HELD') { seat.status = 'AVAILABLE'; seat.bookingId = null; seat.holdExpiresAt = null; }
  }
  #expireOne(s, b) {
    if (b.status !== 'PAYMENT_PENDING') return;
    b.status = 'EXPIRED'; b.paymentStatus = 'UNPAID'; b.expiredAt = new Date().toISOString();
    const entry = s.queueEntries.find(x => x.id === b.queueEntryId); if (entry) entry.status = 'EXPIRED';
    this.#release(s, b);
    s.auditLogs.push({ id: makeId('AUDIT'), type: 'HOLD_EXPIRED', userId: b.userId, bookingId: b.id, at: new Date().toISOString() });
  }
  async expireAndDispatch() {
    return this.store.mutate((s) => {
      const now = Date.now(); const affected = new Set();
      for (const b of s.bookings) if (b.status === 'PAYMENT_PENDING' && Date.parse(b.expiresAt) <= now) { affected.add(b.journeyId); this.#expireOne(s, b); }
      for (const journeyId of affected) this.#dispatch(s, journeyId);
      return { expired: s.bookings.filter(b => b.status === 'EXPIRED').length };
    });
  }
  async cancel({ bookingId, userId }) {
    return this.store.mutate((s) => {
      const b = s.bookings.find(x => x.id === bookingId && x.userId === userId);
      if (!b) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      if (b.status !== 'CONFIRMED') throw new AppError(409, 'NOT_CANCELLABLE', 'Only confirmed demo bookings can be cancelled.');
      b.status = 'CANCELLED'; b.cancelledAt = new Date().toISOString();
      const seat = s.seats.find(x => x.id === b.seatId); seat.status = 'AVAILABLE'; seat.bookingId = null; seat.holdExpiresAt = null;
      const entry = s.queueEntries.find(x => x.id === b.queueEntryId); if (entry) entry.status = 'CANCELLED';
      this.#dispatch(s, b.journeyId);
      s.auditLogs.push({ id: makeId('AUDIT'), type: 'BOOKING_CANCELLED', userId, bookingId, at: new Date().toISOString() });
      return b;
    });
  }
  getEntry(entryId, userId) {
    return this.store.read(s => {
      const entry = s.queueEntries.find(x => x.id === entryId && x.userId === userId);
      if (!entry) throw new AppError(404, 'QUEUE_ENTRY_NOT_FOUND', 'Queue entry not found.');
      const ahead = s.queueEntries.filter(x => x.journeyId === entry.journeyId && x.status === 'WAITING' && x.sequence < entry.sequence).length;
      const booking = s.bookings.find(x => x.id === entry.bookingId) || null;
      return { entry, position: entry.status === 'WAITING' ? ahead + 1 : 0, booking, remainingSeconds: booking?.status === 'PAYMENT_PENDING' ? Math.max(0, Math.ceil((Date.parse(booking.expiresAt) - Date.now()) / 1000)) : 0 };
    });
  }
  metrics() {
    return this.store.read(s => ({ journeys: s.journeys, queue: { waiting: s.queueEntries.filter(x => x.status === 'WAITING').length, admitted: s.queueEntries.filter(x => x.status === 'ADMITTED').length, booked: s.queueEntries.filter(x => x.status === 'BOOKED').length }, inventory: { total: s.seats.length, available: s.seats.filter(x => x.status === 'AVAILABLE').length, held: s.seats.filter(x => x.status === 'HELD').length, booked: s.seats.filter(x => x.status === 'BOOKED').length }, bookings: Object.fromEntries(['PAYMENT_PENDING','CONFIRMED','PAYMENT_FAILED','EXPIRED','CANCELLED'].map(k => [k, s.bookings.filter(b => b.status === k).length])), fraudEvents: s.fraudEvents.length, auditEvents: s.auditLogs.length }));
  }
}
import { assessRequest } from './fraud.service.js';
