# Inventory API

Run the local laboratory API with `node api/server.mjs` from the repository root. It uses Node.js 20 or later, native modules and no server dependencies. The first start copies the pharmacy fixture into `api/data/inventory.json`; later starts read that snapshot.

## Local access

The default address is `http://127.0.0.1:3000`. The demonstration credentials are `lab-admin-local` and `lab-operator-local`, passed as `Authorization: Bearer <token>`. These shared tokens are for local exercises only. They are not user accounts or production authentication.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Listening interface |
| `ADMIN_TOKEN` | `lab-admin-local` | Administrator token |
| `OPERATOR_TOKEN` | `lab-operator-local` | Operator token |
| `DATA_FILE` | `api/data/inventory.json` | Writable snapshot path |
| `CORS_ORIGINS` | Local Angular, Docker and Expo web origins | Comma-separated exact origins; no wildcard |

Binding beyond loopback requires both token variables to be explicitly configured. For a phone on a trusted development network, set `HOST=0.0.0.0`, configure distinct tokens and set the mobile API URL to the computer's LAN address. Do not expose this laboratory server to the public internet. A production deployment needs HTTPS, individual identity, token lifecycle management, authorization audit, rate limiting, a database and a backup policy.

## Routes

All routes except health and CORS preflight require a valid bearer token. Success responses contain the entity or array directly. Errors contain `{ "message": "...", "errors": { "field": "..." } }`, with optional field errors.

| Method and route | Role | Result |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok" }` |
| `GET /api/products` | Both | Active `Product[]` |
| `GET /api/products/sku/:sku` | Both | `{ "exists": boolean }`, including inactive SKUs |
| `GET /api/products/:id` | Both | Product, including archived records |
| `POST /api/products` | Admin | Created product, HTTP 201 |
| `PUT /api/products/:id` | Admin | Updated product |
| `DELETE /api/products/:id` | Admin | Soft delete, HTTP 204 |
| `GET /api/movements` | Both | Immutable movement history |
| `POST /api/movements` | Both | Movement, HTTP 201; identical retry HTTP 200 |
| `POST /api/movements/:id/reverse` | Admin | Appended inverse movement |
| `GET /api/suppliers` | Admin | Supplier array |
| `POST /api/suppliers` | Admin | Created supplier |
| `GET /api/reports` | Admin | Active-product financial summary |
| `GET /api/counts` | Both | Saved physical counts |
| `POST /api/counts` | Both | Created count; identical retry HTTP 200 |

Product filters combine with AND: `?termino=paracetamol&categoria=Medicamentos&soloCriticos=true`. Search matches name, SKU or barcode without case sensitivity. Category matches exactly. Critical means `stockActual <= stockMinimo`.

## Products and movements

Product input contains `sku`, `codigoBarras`, `nombre`, `categoria`, `costoCompra`, `precioVenta`, `stockMinimo`, `esPerecedero` and `fechaVencimiento`. The API assigns `id`, `activo` and derived `stockActual`; clients must omit those fields from writes. SKU uses `^[A-Z]{3}-\d{4}$`, barcode uses 6–20 digits, name uses 4–80 characters, amounts are positive, sale price exceeds cost and minimum stock is a positive integer. A perishable product needs a real ISO date (`YYYY-MM-DD`) today or later. Nonperishable expiry is stored as null. SKU is locked during updates. SKU and barcode remain reserved after soft deletion.

Create a movement with this body:

```json
{
  "productId": "p-paracetamol",
  "tipo": "salida",
  "cantidad": 2,
  "lote": "",
  "motivo": "Dispensing",
  "operationId": "stable-client-generated-uuid"
}
```

Quantity must be a positive safe integer. `tipo` is `entrada` or `salida`. Perishable receipts require a lot. Expired products reject ordinary receipts and withdrawals. The expiry belongs to the product record in this exercise, rather than separate expiry dates for each lot.

Withdrawals automatically consume available lots in receipt order. Omit `lote` or send an empty string for automatic FIFO. A specified withdrawal lot must match every consumed FIFO lot; it cannot bypass an older lot. `asignaciones` records each source receipt, lot and quantity. Server acceptance order is authoritative; device clocks do not reorder the ledger.

Stock is always the sum of receipts minus withdrawals. Clients cannot set it. Validation, stock checks, atomic persistence and state assignment execute synchronously in one process, so two simultaneous withdrawals cannot both spend the same last units.

`operationId` should be generated once on the client and retained for every retry. The same ID and normalized payload return the original movement without adding stock twice. Reusing the ID with changed data returns HTTP 409. Omitting the ID generates a server ID and therefore cannot protect a client retry. Client-created timestamps and arbitrary fields are rejected.

Movement PUT, PATCH and DELETE are prohibited. To undo an error, POST `/api/movements/:id/reverse` with `{ "operationId": "stable-reversal-uuid", "motivo": "Correction" }` or `{}`. This appends an opposite movement containing `reversaDe`; the original remains identical. Each original can be reversed once, and inverse movements cannot themselves be reversed. A consumed receipt cannot be reversed until its withdrawals have been reversed. Reversing a withdrawal restores units to their original FIFO receipts. An identical retry with the same reversal ID returns the same inverse entry.

## Counts and reports

Count input is `{ "items": [{ "codigo": "7750001000011", "cantidad": 3 }], "operationId": "stable-count-id", "motivo": "Shelf count" }`. Codes must identify active product barcodes and appear once; quantities are nonnegative integers. A count is an observation, so saving it does not silently change ledger stock. `incrementarConteo` in the shared package increments the existing barcode row or appends one row without changing the input array. Counts also support durable operation-ID retry detection.

Supplier input is `{ "nombre": "Supplier", "contacto": "sales@example.test" }`. The financial summary returns `productos`, `criticos`, `unidades`, `valorCosto` and `valorVenta`; values use active products and current ledger quantities. Currency is the application's configured display currency, with totals rounded to two decimal places.

## Persistence and verification

`api/seed.json` is an immutable catalogue fixture. The API never writes it. The runtime snapshot is ignored by Git. Writes create a unique temporary file, flush it, then atomically rename it before assigning in-memory state. Rejected validation, authorization and stock operations leave persisted bytes unchanged. A storage failure returns HTTP 500 without accepting the in-memory mutation. Invalid or unsupported snapshots fail startup instead of silently resetting inventory.

This JSON store supports one server instance and one writer process only. It does not coordinate multiple workers, containers or replicas. Atomic rename is not a backup strategy or a complete power-loss guarantee; use a transactional database for that scope.

Run `node --test tests/api.test.mjs` from the root. Tests start isolated ephemeral HTTP servers and temporary snapshots, exercise the public routes, and check stock, FIFO, inverse history, role guards, retries, count persistence, restart recovery, storage failure and unchanged hashes on rejected writes. `createInventoryServer({ dataFile, adminToken, operatorToken })` returns a native HTTP server for integration tests.
