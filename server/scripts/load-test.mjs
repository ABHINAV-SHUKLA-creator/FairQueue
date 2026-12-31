import { performance } from 'node:perf_hooks';

const baseUrl = process.env.BASE_URL || 'http://localhost:4000';
const total = Math.max(1, Number(process.env.USERS || 1000));
const concurrency = Math.max(1, Number(process.env.CONCURRENCY || 100));
const suppliedJourneyId = process.env.JOURNEY_ID;

const journeyResponse = await fetch(`${baseUrl}/api/journeys`);
if (!journeyResponse.ok) throw new Error(`Journey preflight failed with HTTP ${journeyResponse.status}`);
const journeyPayload = await journeyResponse.json();
const journeyId = suppliedJourneyId || journeyPayload.data?.[0]?.id;
if (!journeyId) throw new Error('No journey ID returned by /api/journeys. Set JOURNEY_ID explicitly.');

const results = [];
let next = 0;
const started = performance.now();
async function worker() {
  while (true) {
    const index = next++;
    if (index >= total) return;
    const t0 = performance.now();
    try {
      const response = await fetch(`${baseUrl}/api/queue/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ journeyId, userId: `load-user-${index}`, displayName: `Load User ${index}`, verificationCode: 'FAIRQUEUE' })
      });
      const body = await response.json().catch(() => ({}));
      results.push({ ok: response.ok, status: response.status, ms: performance.now() - t0, code: body.error?.code || body.error?.message || null });
    } catch (error) {
      results.push({ ok: false, status: 0, ms: performance.now() - t0, code: error.code || 'NETWORK_ERROR' });
    }
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
const elapsed = performance.now() - started;
const sorted = results.map(x => x.ms).sort((a, b) => a - b);
const percentile = p => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] || 0;
const successful = results.filter(x => x.ok).length;
const statusCounts = Object.fromEntries([...new Set(results.map(x => x.status))].sort((a, b) => a - b).map(status => [status, results.filter(x => x.status === status).length]));
const errorCounts = Object.fromEntries([...new Set(results.filter(x => x.code).map(x => x.code))].map(code => [code, results.filter(x => x.code === code).length]));
const summary = {
  journeyId,
  targetRequests: total,
  completedRequests: results.length,
  concurrency,
  successfulHttpResponses: successful,
  failedHttpResponses: results.length - successful,
  httpStatusCounts: statusCounts,
  errorCounts,
  throughputRps: Number((results.length / (elapsed / 1000)).toFixed(2)),
  latencyMs: { p50: Number(percentile(50).toFixed(2)), p95: Number(percentile(95).toFixed(2)), p99: Number(percentile(99).toFixed(2)), max: Number((sorted.at(-1) || 0).toFixed(2)) },
  elapsedSeconds: Number((elapsed / 1000).toFixed(2)),
  note: 'HTTP queue-join request latency only. This does not prove simultaneous-user capacity or distributed inventory correctness.'
};
console.log(JSON.stringify(summary, null, 2));
if (successful !== total) process.exitCode = 1;
