import { randomUUID } from 'node:crypto';

/** One dispatcher per journey can run on every app instance; Redis lock serializes dispatch attempts. */
export class QueueDispatcher {
  constructor({ queue, repository, holdSeconds = 60, maxPerRun = 100 }) {
    this.queue = queue;
    this.repository = repository;
    this.holdSeconds = holdSeconds;
    this.maxPerRun = maxPerRun;
  }
  async dispatch() {
    return this.queue.withDispatchLock(async () => {
      const outcomes = [];
      // Reconcile a payment/expiry commit that succeeded in MongoDB before the API could update Redis.
      for (const admittedId of await this.queue.admittedEntries()) {
        const booking = await this.repository.findByQueueEntry(admittedId);
        if (!booking) continue;
        const reconciledState = ({ CONFIRMED: 'BOOKED', PAYMENT_FAILED: 'PAYMENT_FAILED', EXPIRED: 'EXPIRED', CANCELLED: 'CANCELLED' })[booking.status];
        if (reconciledState) await this.queue.mark(admittedId, reconciledState, booking.bookingId || '');
      }
      // Recover a worker crash between Redis claim and Mongo commit / Redis acknowledgement.
      for (const staleId of await this.queue.staleClaims()) {
        const persisted = await this.repository.findByQueueEntry(staleId);
        if (persisted) {
          const recoveredState = ({ CONFIRMED: 'BOOKED', PAYMENT_FAILED: 'PAYMENT_FAILED', EXPIRED: 'EXPIRED', CANCELLED: 'CANCELLED' })[persisted.status] || 'ADMITTED';
          await this.queue.mark(staleId, recoveredState, persisted.bookingId || '');
        }
        else await this.queue.requeue(staleId);
      }
      for (let i = 0; i < this.maxPerRun; i += 1) {
        const entryId = await this.queue.claimNext();
        if (!entryId) break;
        const entry = await this.queue.getEntry(entryId);
        if (!entry) continue;
        const hold = await this.repository.createHold({
          journeyId: this.queue.journeyId,
          userId: entry.userId,
          queueEntryId: entryId,
          holdSeconds: this.holdSeconds
        });
        if (hold.kind === 'SOLD_OUT') {
          await this.queue.requeue(entryId);
          break;
        }
        if (hold.kind === 'PURCHASE_LIMIT') {
          await this.queue.mark(entryId, 'REJECTED', '');
          outcomes.push({ entryId, kind: hold.kind });
          continue;
        }
        await this.queue.mark(entryId, 'ADMITTED', hold.booking.bookingId);
        outcomes.push({ entryId, kind: 'HELD', bookingId: hold.booking.bookingId });
      }
      return outcomes;
    });
  }
}

export function newQueueEntryId() { return `Q-${randomUUID()}`; }
