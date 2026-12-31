import { config } from '../config/config.js';
const buckets = new Map();
export function rateLimit(req, res) {
  const key = req.socket.remoteAddress || 'unknown'; const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || now - bucket.startedAt >= config.rateLimitWindowMs) bucket = { startedAt: now, count: 0 };
  bucket.count++; buckets.set(key, bucket);
  if (buckets.size > 5000) for (const [k,v] of buckets) if (now-v.startedAt > config.rateLimitWindowMs) buckets.delete(k);
  if (bucket.count > config.rateLimitMax) { res.writeHead(429, {'content-type':'application/json','retry-after':'60'}); res.end(JSON.stringify({success:false,error:{code:'RATE_LIMITED',message:'Too many requests. Try again shortly.'}})); return false; }
  return true;
}
