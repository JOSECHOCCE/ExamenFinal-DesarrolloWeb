// Serialize storage and network work together so enqueue cannot overwrite sync.
// A failed head stays durable and prevents later operations from passing it.
export function createOutbox(storage, key = 'farmastock-outbox-v1') {
  let tail = Promise.resolve();
  const locked = action => {
    const result = tail.then(action);
    tail = result.catch(() => {});
    return result;
  };
  const read = async () => JSON.parse((await storage.getItem(key)) || '[]');
  const write = jobs => storage.setItem(key, JSON.stringify(jobs));
  return {
    list: () => locked(read),
    enqueue: job => locked(async () => {
      if (!job.operationId) throw new Error('Operation identity is required');
      const jobs = await read();
      if (jobs.some(item => item.operationId === job.operationId)) throw new Error('Duplicate operation');
      await write([...jobs, { ...job, queuedAt: new Date().toISOString() }]);
    }),
    sync: send => locked(async () => {
      const jobs = await read();
      while (jobs.length) {
        await send(jobs[0]);
        jobs.shift();
        await write(jobs);
      }
    }),
    discard: operationId => locked(async () => {
      const jobs = await read();
      if (jobs[0]?.operationId !== operationId) throw new Error('Review the first queued operation');
      await write(jobs.slice(1));
    })
  };
}
