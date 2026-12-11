import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createInventoryServer } from '../api/server.mjs';
import { incrementarConteo, validarProducto } from '../packages/shared/index.js';

const admin = 'test-admin';
const operator = 'test-operator';
const sample = (suffix = '0001') => ({
  sku: `MED-${suffix}`, codigoBarras: `750${suffix}`, nombre: 'Test medicine',
  categoria: 'Medicamentos', costoCompra: 2, precioVenta: 3, stockMinimo: 5,
  esPerecedero: false, fechaVencimiento: null,
});

async function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'inventory-api-'));
  const dataFile = join(directory, 'inventory.json');
  const server = createInventoryServer({ dataFile, adminToken: admin, operatorToken: operator });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const request = async (path, method = 'GET', body, token = admin) => {
    const response = await fetch(`${url}/api${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = response.status === 204 ? null : await response.json();
    return { status: response.status, body: result, headers: response.headers };
  };
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  });
  const hash = () => createHash('sha256').update(readFileSync(dataFile)).digest('hex');
  const product = async (suffix) => {
    const response = await request('/products', 'POST', sample(suffix));
    assert.equal(response.status, 201);
    return response.body;
  };
  const move = (productId, tipo, cantidad, operationId, lote = 'LOT-A') =>
    request('/movements', 'POST', { productId, tipo, cantidad, operationId, lote });
  return { server, request, hash, product, move, dataFile, url };
}

test('product validation follows the exact SKU and conditional expiry rules', () => {
  assert.deepEqual(validarProducto(sample()), {});
  assert.ok(validarProducto({ ...sample(), sku: 'MED1234' }).sku);
  assert.ok(validarProducto({ ...sample(), precioVenta: 2 }).precioVenta);
  assert.ok(validarProducto({ ...sample(), stockMinimo: 1.5 }).stockMinimo);
  assert.ok(validarProducto({ ...sample(), esPerecedero: true }).fechaVencimiento);
  assert.ok(validarProducto({ ...sample(), esPerecedero: true, fechaVencimiento: '2026-02-30' }).fechaVencimiento);
});

test('scanner increments one row without mutating the original count', () => {
  const rows = [{ codigo: '7500001', cantidad: 2 }];
  assert.deepEqual(incrementarConteo(rows, '7500001'), [{ codigo: '7500001', cantidad: 3 }]);
  assert.deepEqual(rows, [{ codigo: '7500001', cantidad: 2 }]);
  assert.deepEqual(incrementarConteo(rows, '7500002'), [...rows, { codigo: '7500002', cantidad: 1 }]);
});

test('catalogue filters combine and stock is derived from movements', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  assert.equal(product.stockActual, 0);
  assert.equal((await api.move(product.id, 'entrada', 8, 'in-1')).status, 201);
  assert.equal((await api.move(product.id, 'salida', 4, 'out-1')).status, 201);
  const filtered = await api.request('/products?termino=Test&categoria=Medicamentos&soloCriticos=true');
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.find((row) => row.id === product.id).stockActual, 4);
  assert.deepEqual((await api.request('/products?termino=unmatchable')).body, []);
  assert.deepEqual((await api.request('/products/sku/MED-0001')).body, { exists: true });
});

test('invalid, duplicate and manual-stock writes leave persisted bytes unchanged', async (t) => {
  const api = await fixture(t);
  await api.product('0001');
  for (const body of [
    sample('0001'), { ...sample('0002'), codigoBarras: sample().codigoBarras },
    { ...sample('0002'), stockActual: 10 }, { ...sample('0002'), costoCompra: -1 },
  ]) {
    const before = api.hash();
    assert.ok([400, 409].includes((await api.request('/products', 'POST', body)).status));
    assert.equal(api.hash(), before);
  }
});

test('SKU cannot change and soft deletion retains movement history and uniqueness', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  await api.move(product.id, 'entrada', 2, 'in-1');
  const before = api.hash();
  assert.equal((await api.request(`/products/${product.id}`, 'PUT', sample('0002'))).status, 409);
  assert.equal(api.hash(), before);
  assert.equal((await api.request(`/products/${product.id}`, 'PUT', { ...sample(), nombre: 'Updated medicine' })).status, 200);
  assert.equal((await api.request(`/products/${product.id}`, 'DELETE')).status, 204);
  assert.ok(!(await api.request('/products')).body.some((row) => row.id === product.id));
  assert.ok((await api.request('/movements')).body.some((row) => row.productId === product.id));
  assert.equal((await api.request('/products', 'POST', sample())).status, 409);
});

test('parallel withdrawals cannot oversell and rejected requests preserve data', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  await api.move(product.id, 'entrada', 5, 'in-1');
  const results = await Promise.all([
    api.move(product.id, 'salida', 4, 'out-1'), api.move(product.id, 'salida', 4, 'out-2'),
  ]);
  assert.deepEqual(results.map((response) => response.status).sort(), [201, 409]);
  assert.equal((await api.request('/products?termino=Test')).body[0].stockActual, 1);
  const before = api.hash();
  assert.equal((await api.move(product.id, 'salida', 2, 'out-3')).status, 409);
  assert.equal(api.hash(), before);
});

test('retry operation IDs return the first movement and conflict on changed payload', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  const first = await api.move(product.id, 'entrada', 5, 'retry-1');
  const before = api.hash();
  const retry = await api.move(product.id, 'entrada', 5, 'retry-1');
  assert.equal(retry.status, 200);
  assert.equal(retry.body.id, first.body.id);
  assert.equal(api.hash(), before);
  assert.equal((await api.move(product.id, 'entrada', 6, 'retry-1')).status, 409);
  assert.equal(api.hash(), before);
});

test('immutable movement reversal appends once and retains the original bytes', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  await api.move(product.id, 'entrada', 5, 'in-1');
  const withdrawal = (await api.move(product.id, 'salida', 2, 'out-1')).body;
  const before = api.hash();
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    assert.equal((await api.request(`/movements/${withdrawal.id}`, method, method === 'DELETE' ? undefined : {})).status, 405);
    assert.equal(api.hash(), before);
  }
  const reversed = await api.request(`/movements/${withdrawal.id}/reverse`, 'POST', { operationId: 'reverse-1' });
  assert.equal(reversed.status, 201);
  assert.equal(reversed.body.reversaDe, withdrawal.id);
  const history = (await api.request('/movements')).body;
  assert.deepEqual(history.find((row) => row.id === withdrawal.id), withdrawal);
  assert.equal((await api.request('/products?termino=Test')).body[0].stockActual, 5);
  const reversedHash = api.hash();
  assert.equal((await api.request(`/movements/${withdrawal.id}/reverse`, 'POST', { operationId: 'reverse-2' })).status, 409);
  assert.equal(api.hash(), reversedHash);
});

test('FIFO consumes the oldest lot and prevents reversing an already-used receipt', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  const first = (await api.move(product.id, 'entrada', 2, 'in-1', 'OLD')).body;
  const second = (await api.move(product.id, 'entrada', 5, 'in-2', 'NEW')).body;
  const withdrawal = (await api.move(product.id, 'salida', 3, 'out-1', '')).body;
  assert.deepEqual(withdrawal.asignaciones.map(({ entradaId, cantidad }) => ({ entradaId, cantidad })), [
    { entradaId: first.id, cantidad: 2 }, { entradaId: second.id, cantidad: 1 },
  ]);
  const before = api.hash();
  assert.equal((await api.request(`/movements/${first.id}/reverse`, 'POST', { operationId: 'reverse-used' })).status, 409);
  assert.equal(api.hash(), before);
});

test('authorization restricts operator mutations, reports and inverse adjustments', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  const movement = (await api.move(product.id, 'entrada', 5, 'in-1')).body;
  assert.equal((await api.request('/products', 'GET', undefined, '')).status, 401);
  assert.equal((await api.request('/products', 'GET', undefined, operator)).status, 200);
  assert.equal((await api.request('/movements', 'POST', { productId: product.id, tipo: 'salida', cantidad: 1, operationId: 'operator-1' }, operator)).status, 201);
  const before = api.hash();
  for (const [path, method, body] of [
    ['/products', 'POST', sample('0002')], [`/products/${product.id}`, 'DELETE'],
    ['/suppliers', 'POST', { nombre: 'Supplier', contacto: '555' }],
    ['/reports', 'GET'], [`/movements/${movement.id}/reverse`, 'POST', { operationId: 'bad-reverse' }],
  ]) {
    assert.equal((await api.request(path, method, body, operator)).status, 403);
    assert.equal(api.hash(), before);
  }
});

test('counts persist unique rows, suppliers and financial reports reflect ledger stock', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  await api.move(product.id, 'entrada', 3, 'in-1');
  const count = await api.request('/counts', 'POST', { items: [{ codigo: '7500001', cantidad: 2 }] }, operator);
  assert.equal(count.status, 201);
  assert.equal((await api.request('/counts', 'GET', undefined, operator)).body.at(-1).items[0].cantidad, 2);
  const before = api.hash();
  assert.equal((await api.request('/counts', 'POST', { items: [{ codigo: '7500001', cantidad: 1 }, { codigo: '7500001', cantidad: 1 }] })).status, 400);
  assert.equal(api.hash(), before);
  assert.equal((await api.request('/suppliers', 'POST', { nombre: 'Lab supplier', contacto: 'test@example.test' })).status, 201);
  assert.ok((await api.request('/suppliers')).body.some((row) => row.nombre === 'Lab supplier'));
  const report = (await api.request('/reports')).body;
  assert.ok(report.productos >= 1);
  assert.ok(report.unidades >= 3);
  assert.ok(report.valorVenta > report.valorCosto);
  const persisted = JSON.parse(readFileSync(api.dataFile, 'utf8'));
  assert.equal(persisted.counts.at(-1).id, count.body.id);
});

test('health is public and CORS grants only configured local origins', async (t) => {
  const api = await fixture(t);
  const health = await fetch(`${api.url}/api/health`);
  assert.equal(health.status, 200);
  const external = await fetch(`${api.url}/api/health`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(external.status, 403);
  assert.equal(external.headers.get('access-control-allow-origin'), null);
  const local = await fetch(`${api.url}/api/health`, { headers: { Origin: 'http://localhost:4200' } });
  assert.equal(local.headers.get('access-control-allow-origin'), 'http://localhost:4200');
});

test('count operation IDs deduplicate retries and reject changed quantities', async (t) => {
  const api = await fixture(t);
  const body = { operationId: 'offline-count-1', items: [{ codigo: '7750001000011', cantidad: 7 }] };
  const first = await api.request('/counts', 'POST', body, operator);
  assert.equal(first.status, 201);
  const before = api.hash();
  const retry = await api.request('/counts', 'POST', body, operator);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.id, first.body.id);
  assert.equal((await api.request('/counts', 'POST', { ...body, items: [{ codigo: '7750001000011', cantidad: 8 }] })).status, 409);
  assert.equal(api.hash(), before);
});

test('storage failure never accepts an in-memory product mutation', async (t) => {
  const api = await fixture(t);
  const before = api.hash();
  renameSync(api.dataFile, `${api.dataFile}.saved`);
  mkdirSync(api.dataFile);
  assert.equal((await api.request('/products', 'POST', sample())).status, 500);
  assert.deepEqual((await api.request('/products?termino=Test')).body, []);
  rmdirSync(api.dataFile);
  renameSync(`${api.dataFile}.saved`, api.dataFile);
  assert.equal(api.hash(), before);
});

test('persisted movements and deduplication survive a server restart', async (t) => {
  const api = await fixture(t);
  const product = await api.product('0001');
  const movement = (await api.move(product.id, 'entrada', 4, 'persisted-operation')).body;
  await new Promise((resolve) => api.server.close(resolve));
  const restarted = createInventoryServer({ dataFile: api.dataFile, adminToken: admin, operatorToken: operator });
  await new Promise((resolve) => restarted.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => restarted.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${restarted.address().port}/api/movements`, {
    method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: product.id, tipo: 'entrada', cantidad: 4, operationId: 'persisted-operation', lote: 'LOT-A' }),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).id, movement.id);
});

test('authorization requires the Bearer scheme and oversized JSON returns a controlled error', async (t) => {
  const api = await fixture(t);
  const bareToken = await fetch(`${api.url}/api/products`, { headers: { Authorization: admin } });
  assert.equal(bareToken.status, 401);
  const oversized = await fetch(`${api.url}/api/products`, {
    method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: 'x'.repeat(66_000) }),
  });
  assert.equal(oversized.status, 413);
});
