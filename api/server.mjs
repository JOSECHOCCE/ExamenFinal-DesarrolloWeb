import { createServer } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validarMovimiento, validarProducto } from '../packages/shared/index.js';

const apiDirectory = dirname(fileURLToPath(import.meta.url));
const productFields = ['sku', 'codigoBarras', 'nombre', 'categoria', 'costoCompra', 'precioVenta', 'stockMinimo', 'esPerecedero', 'fechaVencimiento'];
const movementFields = ['productId', 'tipo', 'cantidad', 'lote', 'motivo', 'operationId'];
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const fail = (status, message, errors) => { throw Object.assign(new Error(message), { status, errors }); };
const check = (errors) => { if (Object.keys(errors).length) fail(400, 'Validation failed.', errors); };
const pick = (value, fields) => Object.fromEntries(fields.map((key) => [key, value[key]]));
const unknown = (value, fields) => Object.fromEntries(Object.keys(value).filter((key) => !fields.includes(key)).map((key) => [key, 'This field cannot be written.']));
const stock = (state, id) => state.movements.filter((row) => row.productId === id).reduce((total, row) => total + (row.tipo === 'entrada' ? row.cantidad : -row.cantidad), 0);
const withStock = (state, row) => ({ ...row, stockActual: stock(state, row.id) });
const matches = (provided, expected) => {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

function persist(dataFile, candidate) {
  mkdirSync(dirname(dataFile), { recursive: true });
  const temporary = `${dataFile}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const descriptor = openSync(temporary, 'wx', 0o600);
    try {
      writeFileSync(descriptor, `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');
      fsyncSync(descriptor);
    } finally { closeSync(descriptor); }
    renameSync(temporary, dataFile);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

function batches(state, productId) {
  const lots = [];
  for (const row of state.movements.filter((item) => item.productId === productId)) {
    if (row.tipo === 'entrada' && !row.reversaDe) {
      lots.push({ entradaId: row.id, lote: row.lote, cantidad: row.cantidad });
    } else {
      for (const allocation of row.asignaciones) {
        const lot = lots.find((item) => item.entradaId === allocation.entradaId);
        if (!lot) throw new Error('Invalid persisted lot allocation.');
        lot.cantidad += row.tipo === 'entrada' ? allocation.cantidad : -allocation.cantidad;
      }
    }
  }
  return lots;
}

function allocate(state, productId, quantity, requestedLot) {
  const available = batches(state, productId).filter((row) => row.cantidad > 0);
  if (available.reduce((sum, row) => sum + row.cantidad, 0) < quantity) fail(409, 'Insufficient stock.');
  const allocations = [];
  for (const row of available) {
    if (!quantity) break;
    if (requestedLot && row.lote !== requestedLot) fail(409, 'FIFO requires consuming the oldest available lot.');
    const cantidad = Math.min(quantity, row.cantidad);
    allocations.push({ entradaId: row.entradaId, lote: row.lote, cantidad });
    quantity -= cantidad;
  }
  return allocations;
}

async function readBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= 65_536) chunks.push(chunk);
  }
  if (size > 65_536) fail(413, 'Request body exceeds 64 KiB.');
  if (!size) return {};
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { fail(400, 'Invalid JSON body.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Body must be a JSON object.');
  return value;
}

export function createInventoryServer({
  dataFile = process.env.DATA_FILE || resolve(apiDirectory, 'data/inventory.json'),
  adminToken = process.env.ADMIN_TOKEN || 'lab-admin-local',
  operatorToken = process.env.OPERATOR_TOKEN || 'lab-operator-local',
  allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:4200,http://127.0.0.1:4200,http://localhost:8080,http://127.0.0.1:8080,http://localhost:19006').split(',').map((origin) => origin.trim()),
} = {}) {
  if (!adminToken || !operatorToken || adminToken === operatorToken) throw new Error('Distinct admin and operator tokens are required.');
  if (allowedOrigins.includes('*')) throw new Error('Wildcard CORS is not allowed.');
  let state = JSON.parse(readFileSync(existsSync(dataFile) ? dataFile : resolve(apiDirectory, 'seed.json'), 'utf8'));
  if (state.version !== 1 || !['products', 'movements', 'suppliers', 'counts'].every((key) => Array.isArray(state[key]))) throw new Error('Unsupported or invalid persisted inventory.');
  if (!existsSync(dataFile)) persist(dataFile, state);
  const commit = (candidate) => {
    persist(dataFile, candidate);
    state = candidate;
  };
  const adminOnly = (role) => { if (role !== 'admin') fail(403, 'Administrator role required.'); };
  const operationId = (body) => {
    if (body.operationId !== undefined && (!clean(body.operationId) || clean(body.operationId).length > 128)) fail(400, 'Invalid operation ID.');
    return clean(body.operationId) || randomUUID();
  };
  const replay = (id, signature, collection) => {
    const existing = collection.find((row) => row.operationId === id);
    if (!existing) return null;
    if (existing.requestSignature !== signature) fail(409, 'Operation ID already used with a different payload.');
    return existing;
  };
  const publicMovement = ({ requestSignature, ...row }) => row;
  const publicCount = ({ requestSignature, ...row }) => row;

  function dispatch(method, path, query, body, role) {
    if (path === '/api/products/sku' || path.startsWith('/api/products/sku/')) {
      if (method !== 'GET') fail(405, 'Method not allowed.');
      return [200, { exists: state.products.some((row) => row.sku === path.slice('/api/products/sku/'.length)) }];
    }
    if (path === '/api/products' && method === 'GET') {
      const term = clean(query.get('termino')).toLocaleLowerCase();
      const category = clean(query.get('categoria'));
      const critical = query.get('soloCriticos') === 'true';
      return [200, state.products.filter((row) => row.activo).map((row) => withStock(state, row)).filter((row) =>
        (!term || [row.nombre, row.sku, row.codigoBarras].some((value) => value.toLocaleLowerCase().includes(term))) &&
        (!category || row.categoria === category) && (!critical || row.stockActual <= row.stockMinimo))];
    }
    if (path === '/api/products' && method === 'POST') {
      adminOnly(role);
      check({ ...validarProducto(body), ...unknown(body, productFields) });
      if (state.products.some((row) => row.sku === clean(body.sku) || row.codigoBarras === clean(body.codigoBarras))) fail(409, 'SKU and barcode must be unique.');
      const product = { ...pick(body, productFields), sku: clean(body.sku), codigoBarras: clean(body.codigoBarras), nombre: clean(body.nombre), categoria: clean(body.categoria), fechaVencimiento: body.esPerecedero ? body.fechaVencimiento : null, id: randomUUID(), activo: true };
      commit({ ...state, products: [...state.products, product] });
      return [201, withStock(state, product)];
    }
    const productMatch = path.match(/^\/api\/products\/([^/]+)$/);
    if (productMatch) {
      const product = state.products.find((row) => row.id === productMatch[1]);
      if (!product) fail(404, 'Product not found.');
      if (method === 'GET') return [200, withStock(state, product)];
      adminOnly(role);
      if (method === 'DELETE') {
        if (product.activo) commit({ ...state, products: state.products.map((row) => row.id === product.id ? { ...row, activo: false } : row) });
        return [204];
      }
      if (method === 'PUT') {
        if (!product.activo) fail(409, 'Inactive products cannot be edited.');
        if (body.sku !== undefined && body.sku !== product.sku) fail(409, 'SKU cannot be changed.');
        const input = { ...body, sku: product.sku };
        check({ ...validarProducto(input), ...unknown(body, productFields) });
        if (state.products.some((row) => row.id !== product.id && row.codigoBarras === clean(body.codigoBarras))) fail(409, 'Barcode must be unique.');
        const updated = { ...product, ...pick(input, productFields), nombre: clean(body.nombre), categoria: clean(body.categoria), codigoBarras: clean(body.codigoBarras), fechaVencimiento: body.esPerecedero ? body.fechaVencimiento : null };
        commit({ ...state, products: state.products.map((row) => row.id === product.id ? updated : row) });
        return [200, withStock(state, updated)];
      }
      fail(405, 'Method not allowed.');
    }
    if (path === '/api/movements' && method === 'GET') return [200, state.movements.map(publicMovement)];
    if (path === '/api/movements' && method === 'POST') {
      check({ ...validarMovimiento(body), ...unknown(body, movementFields) });
      const id = operationId(body);
      const input = { productId: clean(body.productId), tipo: body.tipo, cantidad: body.cantidad, lote: clean(body.lote), motivo: clean(body.motivo) };
      const signature = JSON.stringify(input);
      const existing = replay(id, signature, state.movements);
      if (existing) return [200, publicMovement(existing)];
      const product = state.products.find((row) => row.id === input.productId && row.activo);
      if (!product) fail(404, 'Active product not found.');
      if (product.esPerecedero && product.fechaVencimiento < new Date().toISOString().slice(0, 10)) fail(409, 'Expired products cannot enter or leave stock.');
      if (product.esPerecedero && input.tipo === 'entrada' && !input.lote) fail(400, 'Lot is required for perishable products.', { lote: 'Lot is required.' });
      if (!Number.isSafeInteger(stock(state, product.id) + (input.tipo === 'entrada' ? input.cantidad : -input.cantidad))) fail(400, 'Stock exceeds the supported integer range.');
      const asignaciones = input.tipo === 'salida' ? allocate(state, product.id, input.cantidad, input.lote) : [];
      const movement = { ...input, id: randomUUID(), operationId: id, createdAt: new Date().toISOString(), reversaDe: null, asignaciones, requestSignature: signature };
      commit({ ...state, movements: [...state.movements, movement] });
      return [201, publicMovement(movement)];
    }
    const reverseMatch = path.match(/^\/api\/movements\/([^/]+)\/reverse$/);
    if (reverseMatch && method === 'POST') {
      adminOnly(role);
      check(unknown(body, ['operationId', 'motivo']));
      if (body.motivo !== undefined && (typeof body.motivo !== 'string' || body.motivo.length > 240)) fail(400, 'Invalid reversal reason.');
      const id = operationId(body);
      const signature = JSON.stringify({ reversaDe: reverseMatch[1], motivo: clean(body.motivo) });
      const existing = replay(id, signature, state.movements);
      if (existing) return [200, publicMovement(existing)];
      const original = state.movements.find((row) => row.id === reverseMatch[1]);
      if (!original) fail(404, 'Movement not found.');
      if (original.reversaDe || state.movements.some((row) => row.reversaDe === original.id)) fail(409, 'Movement cannot be reversed again.');
      let allocations = original.asignaciones;
      if (original.tipo === 'entrada') {
        const available = batches(state, original.productId).find((row) => row.entradaId === original.id);
        if (!available || available.cantidad < original.cantidad) fail(409, 'Receipt has already been consumed. Reverse its withdrawals first.');
        allocations = [{ entradaId: original.id, lote: original.lote, cantidad: original.cantidad }];
      }
      const nextStock = stock(state, original.productId) + (original.tipo === 'salida' ? original.cantidad : -original.cantidad);
      if (!Number.isSafeInteger(nextStock) || nextStock < 0) fail(409, 'Inverse adjustment would create invalid stock.');
      const movement = { id: randomUUID(), productId: original.productId, tipo: original.tipo === 'entrada' ? 'salida' : 'entrada', cantidad: original.cantidad, lote: original.lote, motivo: clean(body.motivo) || 'Inverse adjustment', operationId: id, createdAt: new Date().toISOString(), reversaDe: original.id, asignaciones: allocations, requestSignature: signature };
      commit({ ...state, movements: [...state.movements, movement] });
      return [201, publicMovement(movement)];
    }
    if (path.startsWith('/api/movements/')) fail(405, 'Movements are immutable; use an inverse adjustment.');
    if (path === '/api/suppliers') {
      adminOnly(role);
      if (method === 'GET') return [200, state.suppliers];
      if (method === 'POST') {
        const errors = unknown(body, ['nombre', 'contacto']);
        if (!clean(body.nombre) || clean(body.nombre).length > 80) errors.nombre = 'Supplier name is required (maximum 80 characters).';
        if (!clean(body.contacto) || clean(body.contacto).length > 160) errors.contacto = 'Contact is required (maximum 160 characters).';
        check(errors);
        const supplier = { id: randomUUID(), nombre: clean(body.nombre), contacto: clean(body.contacto) };
        commit({ ...state, suppliers: [...state.suppliers, supplier] });
        return [201, supplier];
      }
    }
    if (path === '/api/reports' && method === 'GET') {
      adminOnly(role);
      const products = state.products.filter((row) => row.activo).map((row) => withStock(state, row));
      const sum = (field) => Math.round(products.reduce((total, row) => total + row.stockActual * row[field], 0) * 100) / 100;
      return [200, { productos: products.length, criticos: products.filter((row) => row.stockActual <= row.stockMinimo).length, unidades: products.reduce((total, row) => total + row.stockActual, 0), valorCosto: sum('costoCompra'), valorVenta: sum('precioVenta') }];
    }
    if (path === '/api/counts' && method === 'GET') return [200, state.counts.map(publicCount)];
    if (path === '/api/counts' && method === 'POST') {
      check(unknown(body, ['items', 'operationId', 'motivo']));
      if (!Array.isArray(body.items) || !body.items.length || body.items.length > 1000) fail(400, 'A count needs 1–1000 items.');
      const codes = new Set();
      const items = body.items.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) fail(400, 'Invalid count row.');
        check(unknown(item, ['codigo', 'cantidad']));
        const codigo = clean(item.codigo);
        if (!codigo || codigo.length > 80 || codes.has(codigo) || !Number.isSafeInteger(item.cantidad) || item.cantidad < 0) fail(400, 'Count rows need unique codes and nonnegative integer quantities.');
        codes.add(codigo);
        return { codigo, cantidad: item.cantidad };
      });
      if (body.motivo !== undefined && (typeof body.motivo !== 'string' || body.motivo.length > 240)) fail(400, 'Invalid count reason.');
      const id = operationId(body);
      const signature = JSON.stringify({ items, motivo: clean(body.motivo) });
      const existing = replay(id, signature, state.counts);
      if (existing) return [200, publicCount(existing)];
      if (items.some((item) => !state.products.some((product) => product.activo && product.codigoBarras === item.codigo))) fail(400, 'Count contains an unknown barcode.');
      const count = { id: randomUUID(), items, motivo: clean(body.motivo), operationId: id, createdAt: new Date().toISOString(), role, requestSignature: signature };
      commit({ ...state, counts: [...state.counts, count] });
      return [201, publicCount(count)];
    }
    fail(404, 'Endpoint not found.');
  }

  return createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    try {
      const origin = request.headers.origin;
      if (origin) {
        if (!allowedOrigins.includes(origin)) fail(403, 'Origin is not allowed.');
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
      }
      if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        response.writeHead(204).end();
        return;
      }
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && url.pathname === '/api/health') {
        response.writeHead(200).end(JSON.stringify({ status: 'ok' }));
        return;
      }
      const token = /^Bearer (\S+)$/.exec(request.headers.authorization || '')?.[1] || '';
      const role = matches(token, adminToken) ? 'admin' : matches(token, operatorToken) ? 'operator' : null;
      if (!role) fail(401, 'A valid bearer token is required.');
      const body = await readBody(request);
      let path;
      try { path = decodeURIComponent(url.pathname); } catch { fail(400, 'Invalid URL encoding.'); }
      // Dispatch, persistence and state assignment are synchronous: requests cannot interleave a read-check-write.
      const [status, result] = dispatch(request.method, path, url.searchParams, body, role);
      response.writeHead(status).end(result === undefined ? undefined : JSON.stringify(result));
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) console.error('Inventory operation failed:', error.message);
      response.writeHead(status).end(JSON.stringify({ message: status === 500 ? 'Inventory storage failed; no change was accepted.' : error.message, ...(error.errors ? { errors: error.errors } : {}) }));
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host) && (!process.env.ADMIN_TOKEN || !process.env.OPERATOR_TOKEN)) {
    throw new Error('Configure ADMIN_TOKEN and OPERATOR_TOKEN before binding beyond loopback.');
  }
  const server = createInventoryServer();
  server.listen(Number(process.env.PORT || 3000), host, () => console.log(`Inventory API listening on http://${host}:${server.address().port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => process.exit(0)));
}
