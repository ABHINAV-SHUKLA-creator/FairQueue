// Transparent demo rules, not a production bot classifier. Signals trigger a
// challenge/review; no single IP/device signal is treated as proof of abuse.
export function assessRequest({ userAgent = '', recentRequests = 0, userId = '' }) {
  let score = 0; const signals = [];
  if (!userAgent || /headless|phantom|selenium|playwright|puppeteer/i.test(userAgent)) { score += 45; signals.push('AUTOMATION_LIKE_USER_AGENT'); }
  if (recentRequests > 25) { score += 35; signals.push('HIGH_REQUEST_RATE'); }
  if (/^(bot|test-bot|scalper)/i.test(userId)) { score += 25; signals.push('SUSPICIOUS_TEST_ACCOUNT_PATTERN'); }
  return { score: Math.min(score, 100), signals, action: score >= 45 ? 'CHALLENGE' : 'ALLOW' };
}
