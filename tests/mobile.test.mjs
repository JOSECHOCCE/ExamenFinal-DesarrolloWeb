import test from 'node:test';
import assert from 'node:assert/strict';
import { createOutbox } from '../mobile/outbox.js';

const storage = () => {
  const values = new Map();
  return { getItem: async k => values.get(k) ?? null, setItem: async (k, v) => { values.set(k, v); } };
};

test('offline queue persists FIFO ordering across restart and concurrent enqueue', async () => {
  const disk = storage();
  const queue = createOutbox(disk);
  await Promise.all([queue.enqueue({ operationId: 'one' }), queue.enqueue({ operationId: 'two' })]);
  const restarted = createOutbox(disk);
  const sent = [];
  await restarted.sync(async job => { sent.push(job.operationId); });
  assert.deepEqual(sent, ['one', 'two']);
  assert.deepEqual(await restarted.list(), []);
});

test('stock conflict preserves the first movement and blocks later movements', async () => {
  const queue = createOutbox(storage());
  await queue.enqueue({ operationId: 'conflict' });
  await queue.enqueue({ operationId: 'later' });
  const sent = [];
  await assert.rejects(queue.sync(async job => {
    sent.push(job.operationId);
    throw new Error('Insufficient stock');
  }), /Insufficient stock/);
  assert.deepEqual(sent, ['conflict']);
  assert.equal((await queue.list()).length, 2);
});

test('lost response retries the same operation identity', async () => {
  const queue = createOutbox(storage());
  await queue.enqueue({ operationId: 'stable-id', cantidad: 1 });
  await assert.rejects(queue.sync(async () => { throw new Error('Network lost'); }));
  let identity;
  await queue.sync(async job => { identity = job.operationId; });
  assert.equal(identity, 'stable-id');
});

test('concurrent sync sends each queued job once', async () => {
  const queue = createOutbox(storage());
  await queue.enqueue({ operationId: 'one' });
  let calls = 0;
  await Promise.all([queue.sync(async () => { calls++; }), queue.sync(async () => { calls++; })]);
  assert.equal(calls, 1);
});

test('only the explicitly selected head can be discarded after review', async () => {
  const queue = createOutbox(storage());
  await queue.enqueue({ operationId: 'one' });
  await queue.enqueue({ operationId: 'two' });
  await assert.rejects(queue.discard('two'), /first/);
  await queue.discard('one');
  assert.deepEqual((await queue.list()).map(x => x.operationId), ['two']);
});
