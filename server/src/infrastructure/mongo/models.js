import mongoose from 'mongoose';
const { Schema } = mongoose;

const seatSchema = new Schema({
  journeyId: { type: String, required: true, index: true },
  seatNumber: { type: String, required: true },
  status: { type: String, enum: ['AVAILABLE', 'HELD', 'BOOKED'], default: 'AVAILABLE', index: true },
  bookingId: { type: String, default: null },
  holdExpiresAt: { type: Date, default: null }
}, { timestamps: true });
seatSchema.index({ journeyId: 1, seatNumber: 1 }, { unique: true });
seatSchema.index({ journeyId: 1, status: 1, seatNumber: 1 });

const bookingSchema = new Schema({
  bookingId: { type: String, required: true, unique: true },
  journeyId: { type: String, required: true, index: true },
  userId: { type: String, required: true, index: true },
  queueEntryId: { type: String, required: true, unique: true },
  seatNumber: { type: String, required: true },
  status: { type: String, enum: ['PAYMENT_PENDING', 'CONFIRMED', 'PAYMENT_FAILED', 'EXPIRED', 'CANCELLED'], required: true, index: true },
  amount: { type: Number, required: true },
  expiresAt: { type: Date, required: true, index: true },
  idempotencyKey: { type: String, default: null },
  paymentProviderReference: { type: String, default: null }
}, { timestamps: true });
bookingSchema.index({ userId: 1, journeyId: 1, status: 1 });
// Enforces the one-active-ticket policy even if two API instances race.
bookingSchema.index(
  { userId: 1, journeyId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['PAYMENT_PENDING', 'CONFIRMED'] } }, name: 'one_active_booking_per_user_journey' }
);

const journeySchema = new Schema({
  journeyId: { type: String, unique: true },
  name: { type: String, required: true },
  trainNumber: { type: String, default: '12920' },
  from: { type: String, default: 'Indore' },
  to: { type: String, default: 'Bhopal' },
  journeyDate: { type: String, default: 'Demo date' },
  departure: { type: String, default: '08:30' },
  fare: { type: Number, required: true }
}, { timestamps: true });
const auditSchema = new Schema({ eventId: { type: String, unique: true }, type: { type: String, index: true }, journeyId: String, userId: String, bookingId: String, payload: Schema.Types.Mixed }, { timestamps: true });

export const Seat = mongoose.models.FQSeat || mongoose.model('FQSeat', seatSchema);
export const Booking = mongoose.models.FQBooking || mongoose.model('FQBooking', bookingSchema);
export const Journey = mongoose.models.FQJourney || mongoose.model('FQJourney', journeySchema);
export const AuditEvent = mongoose.models.FQAuditEvent || mongoose.model('FQAuditEvent', auditSchema);
