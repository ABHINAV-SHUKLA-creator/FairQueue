// Serializes mutations inside this single-process demo. Multi-instance deployments
// must replace this with MongoDB transactions/conditional writes and a shared queue.
export function createSerialExecutor() {
  let tail = Promise.resolve();
  return (task) => {
    const result = tail.then(task, task);
    tail = result.catch(() => {});
    return result;
  };
}
