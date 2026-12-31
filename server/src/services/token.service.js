import crypto from 'node:crypto';
import { config } from '../config/config.js';
const sign = (value) => crypto.createHmac('sha256', config.tokenSecret).update(value).digest('hex');
export function createQueueToken(entryId, userId) {
  const payload = Buffer.from(JSON.stringify({ entryId, userId })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
export function verifyQueueToken(token, entryId, userId) {
  if (!token || typeof token !== 'string') return false;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = sign(payload);
  const a = Buffer.from(signature); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString()); return decoded.entryId === entryId && decoded.userId === userId; }
  catch { return false; }
}
