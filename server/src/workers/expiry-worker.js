/** Safe to run in multiple processes: Mongo conditional state transitions claim each expiry once. */
export function startExpiryWorker(repository, { intervalMs = 2000, batchSize = 200, logger = console, onExpired = async () => {} } = {}) {
  let stopped = false;
  let timer;
  const tick = async () => {
    if (stopped) return;
    try {
      const expiredQueueEntryIds = await repository.expireBatch(batchSize);
      if (expiredQueueEntryIds.length) {
        await onExpired(expiredQueueEntryIds);
        logger.info?.({ event: 'holds_expired', count: expiredQueueEntryIds.length });
      }
    } catch (error) {
      logger.error?.({ event: 'expiry_worker_error', message: error.message });
    } finally {
      if (!stopped) timer = setTimeout(tick, intervalMs);
    }
  };
  timer = setTimeout(tick, 0);
  return () => { stopped = true; clearTimeout(timer); };
}
