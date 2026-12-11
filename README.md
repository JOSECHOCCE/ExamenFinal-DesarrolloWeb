# FarmaStock - Laboratory 14

Angular Material inventory dashboard, a local REST API with an immutable Kardex, and a React Native operator app. This project implements the final IS-882 laboratory; the Spanish report and capture guide accompany the source ZIP.

## Run with Docker

```powershell
docker compose up --build -d
```

Open http://localhost:8080. The API is available at http://localhost:3000/api. Compose persists inventory in the `inventory-data` volume. The seed is only copied when no database exists; restarting keeps your movements.

## Run locally

Use Node 20.19 or later within Node 20 for the assignment's build environment. The lock file records Angular 19.2 and Material 19.2. Install from this directory:

```powershell
npm.cmd ci
npm.cmd run api
```

In a second terminal:

```powershell
npm.cmd start
```

Open http://localhost:4200. Angular proxies `/api` to port 3000.

The demonstration API uses `lab-admin-local` and `lab-operator-local` for its two roles. The web session accepts an administrator token; the mobile app accepts an operator token. Override `ADMIN_TOKEN` and `OPERATOR_TOKEN` in the API environment for your own local practice. Tokens are laboratory access controls, not a user identity system. Keep this application on a trusted local network; production requires a real identity provider, TLS, and a transactional database. Do not put real credentials or inventory data in a public repository.

## Mobile operator

```powershell
cd mobile
npm.cmd ci
npx.cmd expo start
```

Enter your PC's LAN API URL and the operator token on the phone. A physical phone cannot reach the PC through `localhost`. For a local Node API, configure ADMIN_TOKEN and OPERATOR_TOKEN explicitly, then set `$env:HOST='0.0.0.0'` in its terminal before starting it; permit only the trusted LAN in your firewall. Compose intentionally binds port 3000 to loopback, so use the local API for the phone or explicitly configure a LAN binding.

The mobile app caches the catalogue, stores movements and counts in a persistent FIFO outbox, and retries every 15 seconds while foregrounded or when returning to the app. A failed head stops the queue. Review physical inventory before discarding a conflicting local operation. The stable `operationId` makes network retries idempotent. Camera scans add one unit to a single count row; a count is a review record and never edits stock directly.

## Verify

```powershell
npm.cmd run test:api
npm.cmd run test:mobile
npm.cmd test -- --watch=false --browsers=ChromeHeadless
npm.cmd run build -- --configuration=production
docker compose config --quiet
```

Karma requires a Chromium browser. If Chrome is not installed on Windows, set `$env:CHROME_BIN='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'` before running the tests. Android bundling is checked separately in `mobile` using `npx.cmd expo export --platform android`; bundling is not evidence of execution on a physical phone.

## Main modules

| Location | Responsibility |
| --- | --- |
| `src/app` | Combined reactive search, reusable product dialog, stock movements, suppliers and financial summary |
| `api` | Durable local REST API, roles, immutable movements and idempotency |
| `packages/shared` | Runtime validation, data contracts and barcode count accumulation |
| `mobile` | Operator catalogue, camera, offline outbox and counts |
| `tests` | Isolated API and persistent-outbox tests |
| `.github/workflows/ci-cd.yml` | Jasmine/API tests, production build, then Docker build; no registry publication |

Stock always comes from confirmed movements. Product editing never accepts a manually supplied stock value. Products with history are deactivated; movement corrections append an inverse movement. The local JSON store serializes changes in one API process; it does not provide distributed or multi-process locking.

The detailed HTTP contract and role limitations are in `api/README.md`. Source requirements and verification progress are recorded in `odd/tasks/laboratorio-14.md`.

