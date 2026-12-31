import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { Seat, Booking, AuditEvent, Journey } from './models.js';

/** All seat ownership transitions are committed with their booking/audit record in a Mongo transaction. */
export class MongoBookingRepository {
  async findByQueueEntry(queueEntryId) {
    return Booking.findOne({ queueEntryId }).lean();
  }

  async createHold({ journeyId, userId, queueEntryId, holdSeconds }) {
    const session = await mongoose.startSession();
    const bookingId = `B-${randomUUID()}`;
    try {
      let result;
      await session.withTransaction(async () => {
        const active = await Booking.exists({ journeyId, userId, status: { $in: ['PAYMENT_PENDING', 'CONFIRMED'] } }).session(session);
        if (active) { result = { kind: 'PURCHASE_LIMIT' }; return; }
        const expiresAt = new Date(Date.now() + holdSeconds * 1000);
        const seat = await Seat.findOneAndUpdate(
          { journeyId, status: 'AVAILABLE' },
          { $set: { status: 'HELD', bookingId, holdExpiresAt: expiresAt } },
          { new: true, sort: { seatNumber: 1 }, session }
        );
        if (!seat) { result = { kind: 'SOLD_OUT' }; return; }
        const journey = await Journey.findOne({ journeyId }).session(session);
        if (!journey) throw new Error(`Journey ${journeyId} does not exist`);
        const [booking] = await Booking.create([{
          bookingId, journeyId, userId, queueEntryId, seatNumber: seat.seatNumber,
          status: 'PAYMENT_PENDING', amount: journey.fare, expiresAt
        }], { session });
        await AuditEvent.create([{ eventId: randomUUID(), type: 'SEAT_HELD', journeyId, userId, bookingId, payload: { seatNumber: seat.seatNumber, queueEntryId } }], { session });
        result = { kind: 'HELD', booking: booking.toObject() };
      });
      return result;
    } catch (error) {
      if (error?.code === 11000 && error?.keyPattern?.userId && error?.keyPattern?.journeyId) return { kind: 'PURCHASE_LIMIT' };
      throw error;
    } finally { await session.endSession(); }
  }

  async settlePayment({ bookingId, userId, outcome, idempotencyKey, providerReference = null }) {
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        const booking = await Booking.findOne({ bookingId, userId }).session(session);
        if (!booking) { result = { kind: 'NOT_FOUND' }; return; }
        if (booking.idempotencyKey === idempotencyKey) { result = { kind: 'REPLAY', booking: booking.toObject() }; return; }
        if (booking.status !== 'PAYMENT_PENDING') { result = { kind: 'NOT_PAYABLE', booking: booking.toObject() }; return; }
        if (booking.expiresAt <= new Date()) {
          booking.status = 'EXPIRED';
          await booking.save({ session });
          const seatUpdate = await Seat.updateOne({ journeyId: booking.journeyId, seatNumber: booking.seatNumber, bookingId, status: 'HELD' }, { $set: { status: 'AVAILABLE', bookingId: null, holdExpiresAt: null } }, { session });
          if (seatUpdate.modifiedCount !== 1) throw new Error('Seat ownership invariant failed during hold expiry');
          await AuditEvent.create([{ eventId: randomUUID(), type: 'HOLD_EXPIRED', journeyId: booking.journeyId, userId, bookingId, payload: {} }], { session });
          result = { kind: 'EXPIRED', booking: booking.toObject() };
          return;
        }
        booking.idempotencyKey = idempotencyKey;
        booking.paymentProviderReference = providerReference;
        if (outcome === 'SUCCESS') {
          booking.status = 'CONFIRMED';
          const seatUpdate = await Seat.updateOne({ journeyId: booking.journeyId, seatNumber: booking.seatNumber, bookingId, status: 'HELD' }, { $set: { status: 'BOOKED', holdExpiresAt: null } }, { session });
          if (seatUpdate.modifiedCount !== 1) throw new Error('Seat ownership invariant failed during payment confirmation');
        } else {
          booking.status = 'PAYMENT_FAILED';
          const seatUpdate = await Seat.updateOne({ journeyId: booking.journeyId, seatNumber: booking.seatNumber, bookingId, status: 'HELD' }, { $set: { status: 'AVAILABLE', bookingId: null, holdExpiresAt: null } }, { session });
          if (seatUpdate.modifiedCount !== 1) throw new Error('Seat ownership invariant failed during payment failure');
        }
        await booking.save({ session });
        await AuditEvent.create([{ eventId: randomUUID(), type: `PAYMENT_${outcome}`, journeyId: booking.journeyId, userId, bookingId, payload: { providerReference } }], { session });
        result = { kind: 'SETTLED', booking: booking.toObject() };
      });
      return result;
    } finally { await session.endSession(); }
  }


  async getBooking(bookingId, userId) {
    return Booking.findOne({ bookingId, userId }).lean();
  }

  async metrics(journeyId) {
    const counts = await Seat.aggregate([
      { $match: { journeyId } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);
    const inventory = { available: 0, held: 0, booked: 0, total: 0 };
    for (const item of counts) {
      inventory.total += item.count;
      if (item._id === 'AVAILABLE') inventory.available = item.count;
      if (item._id === 'HELD') inventory.held = item.count;
      if (item._id === 'BOOKED') inventory.booked = item.count;
    }
    return { inventory, queue: { waiting: 0 } };
  }

  async cancelBooking({ bookingId, userId }) {
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        const booking = await Booking.findOne({ bookingId, userId }).session(session);
        if (!booking) { result = { kind: 'NOT_FOUND' }; return; }
        if (booking.status === 'CANCELLED') { result = { kind: 'REPLAY', booking: booking.toObject() }; return; }
        if (booking.status !== 'CONFIRMED') { result = { kind: 'NOT_CANCELLABLE', booking: booking.toObject() }; return; }
        booking.status = 'CANCELLED';
        const seatUpdate = await Seat.updateOne(
          { journeyId: booking.journeyId, seatNumber: booking.seatNumber, bookingId, status: 'BOOKED' },
          { $set: { status: 'AVAILABLE', bookingId: null, holdExpiresAt: null } },
          { session }
        );
        if (seatUpdate.modifiedCount !== 1) throw new Error('Seat ownership invariant failed during cancellation');
        await booking.save({ session });
        await AuditEvent.create([{ eventId: randomUUID(), type: 'BOOKING_CANCELLED', journeyId: booking.journeyId, userId, bookingId, payload: { seatNumber: booking.seatNumber } }], { session });
        result = { kind: 'CANCELLED', booking: booking.toObject() };
      });
      return result;
    } finally { await session.endSession(); }
  }

  async expireBatch(batchSize = 200) {
    const expired = await Booking.find({ status: 'PAYMENT_PENDING', expiresAt: { $lte: new Date() } }).sort({ expiresAt: 1 }).limit(batchSize).lean();
    const expiredQueueEntryIds = [];
    for (const item of expired) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const claimed = await Booking.findOneAndUpdate({ bookingId: item.bookingId, status: 'PAYMENT_PENDING', expiresAt: { $lte: new Date() } }, { $set: { status: 'EXPIRED' } }, { new: true, session });
          if (!claimed) return;
          const seatUpdate = await Seat.updateOne({ journeyId: item.journeyId, seatNumber: item.seatNumber, bookingId: item.bookingId, status: 'HELD' }, { $set: { status: 'AVAILABLE', bookingId: null, holdExpiresAt: null } }, { session });
          if (seatUpdate.modifiedCount !== 1) throw new Error('Seat ownership invariant failed during expiry worker');
          await AuditEvent.create([{ eventId: randomUUID(), type: 'HOLD_EXPIRED', journeyId: item.journeyId, userId: item.userId, bookingId: item.bookingId, payload: {} }], { session });
          expiredQueueEntryIds.push(item.queueEntryId);
        });
      } finally { await session.endSession(); }
    }
    return expiredQueueEntryIds;
  }
}
