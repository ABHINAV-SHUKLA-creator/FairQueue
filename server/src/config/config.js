import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
export const config = {
  port: Number(process.env.PORT || 4000),
  dataFile: process.env.DATA_FILE || path.resolve(here, '../../data/fairqueue.json'),
  tokenSecret: process.env.TOKEN_SECRET || 'local-demo-secret-change-before-deployment',
  holdSeconds: Number(process.env.HOLD_SECONDS || 60),
  maxTicketsPerUser: Number(process.env.MAX_TICKETS_PER_USER || 1),
  rateLimitWindowMs: 60_000,
  rateLimitMax: 90,
  allowedOrigin: process.env.ALLOWED_ORIGIN || '*'
};
