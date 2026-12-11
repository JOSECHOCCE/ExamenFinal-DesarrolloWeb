import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { incrementarConteo } from '../packages/shared/index.js';

// Execute the actual UI callbacks without requiring a phone or React renderer.
const source = readFileSync(new URL('../mobile/App.js', import.meta.url), 'utf8');
const callbacks = source.slice(source.indexOf('  async function scan('), source.indexOf('  return <View'));
const code = '7750001000011';
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function fixture({ enqueueGate, storageGate } = {}) {
  const state = { draft: JSON.stringify([{ codigo: code, cantidad: 1 }]), queued: [], scanner: true };
  const context = {
    counts: [{ codigo: code, cantidad: 1 }], busy: false,
    scanLock: { current: false }, countWrite: { current: false },
    products: [{ codigoBarras: code }], incrementarConteo,
    Alert: { alert(...args) { assert.fail(JSON.stringify(args)); } },
    newId: () => 'scanner-regression-1',
    setScanner(value) { state.scanner = value; },
    setBusy(value) { context.busy = value; },
    setMessage() {}, setQueue() {}, synchronize() {},
    setCounts(value) { context.counts = value; },
    AsyncStorage: { async setItem(key, value) {
      if (storageGate && value !== '[]') await storageGate.promise;
      state.draft = value;
    } },
    outbox: {
      async enqueue(job) {
        state.queued.push(structuredClone(job));
        if (enqueueGate) await enqueueGate.promise;
      },
      async list() { return state.queued; }
    }
  };
  vm.createContext(context);
  vm.runInContext(callbacks + ';globalThis.runScan = scan; globalThis.runSend = sendCount;', context);
  return { context, state };
}

test('sending a count closes scanning and ignores a late camera callback', async () => {
  const enqueueGate = deferred();
  const { context, state } = fixture({ enqueueGate });
  const sending = context.runSend();
  assert.equal(state.scanner, false);
  await context.runScan(code);
  assert.equal(JSON.parse(state.draft)[0].cantidad, 1);
  enqueueGate.resolve();
  await sending;
  assert.equal(state.queued.length, 1);
  assert.equal(state.queued[0].items[0].cantidad, 1);
  assert.equal(state.draft, '[]');
  assert.equal(context.countWrite.current, false);
});

test('an in-flight scan must become durable before a count can be submitted', async () => {
  const storageGate = deferred();
  const { context, state } = fixture({ storageGate });
  const scanning = context.runScan(code);
  await context.runSend();
  assert.equal(state.queued.length, 0);
  assert.equal(JSON.parse(state.draft)[0].cantidad, 1);
  storageGate.resolve();
  await scanning;
  assert.equal(JSON.parse(state.draft)[0].cantidad, 2);
  await context.runSend();
  assert.equal(state.queued.length, 1);
  assert.equal(state.queued[0].items[0].cantidad, 2);
  assert.equal(state.draft, '[]');
  assert.equal(context.countWrite.current, false);
});
