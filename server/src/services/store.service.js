import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config/config.js';
import { createSerialExecutor } from '../domain/serial.js';

const id = (prefix) => `${prefix}_${crypto.randomUUID()}`;
function seed() {
  const journeyId = 'JNY-IND-BPL-001';
  return {
    meta: { nextSequence: 1, createdAt: new Date().toISOString() },
    journeys: [{ id: journeyId, trainNumber: '12919', trainName: 'Malwa Express (Demo)', from: 'Indore', to: 'Bhopal', journeyDate: '2027-01-15', departure: '21:00', fare: 500, totalSeats: 10 }],
    seats: Array.from({ length: 10 }, (_, i) => ({ id: `SEAT-${String(i + 1).padStart(3, '0')}`, journeyId, coach: 'S1', seatNumber: String(i + 1), status: 'AVAILABLE', bookingId: null, holdExpiresAt: null })),
    queueEntries: [], bookings: [], fraudEvents: [], auditLogs: []
  };
}
export class Store {
  #state; #serialize = createSerialExecutor();
  async init() {
    await fs.mkdir(path.dirname(config.dataFile), { recursive: true });
    try { this.#state = JSON.parse(await fs.readFile(config.dataFile, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; this.#state = seed(); await this.#persist(); }
    return this;
  }
  snapshot() { return structuredClone(this.#state); }
  read(fn) { return fn(this.#state); }
  mutate(fn) { return this.#serialize(async () => { try { const result = await fn(this.#state); await this.#persist(); return structuredClone(result); } catch (error) { await this.#persist(); throw error; } }); }
  async reset() { return this.#serialize(async () => { this.#state = seed(); await this.#persist(); return this.snapshot(); }); }
  async #persist() {
    const temp = `${config.dataFile}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(this.#state, null, 2));
    await fs.rename(temp, config.dataFile);
  }
}
export const makeId = id;
