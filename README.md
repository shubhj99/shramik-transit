# Shramik Transit

Industrial shift transport and investor analysis for Indian manufacturing clusters. The operations workflow links residential pickup hubs, employer shifts, driver boarding, GPS evidence and a factory settlement ledger.

## Run locally

Requires Node.js 24, Corepack and a running Docker Engine with Linux containers. Use the synthetic seed on a dedicated local database.

```powershell
corepack enable
pnpm install --frozen-lockfile
Copy-Item .env.example .env
$jwt = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
$totp = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
(Get-Content -Raw .env).Replace("JWT_SECRET=","JWT_SECRET=$jwt").Replace("TOTP_SECRET=","TOTP_SECRET=$totp").Replace("DEMO_ENABLED=false","DEMO_ENABLED=true") | Set-Content .env
docker compose up -d --wait
$env:DATABASE_URL = 'postgresql://shramik:shramik_local@localhost:5432/shramik_transit'
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Set `DATABASE_URL` in the shell when running the Prisma CLI. The API, the worker apps and local provisioning read the repository’s `.env`. Restart the dev processes when editing configuration.

| Surface | URL |
| --- | --- |
| Operations | [localhost:3000](http://localhost:3000) |
| Investor deck | [localhost:3000/deck](http://localhost:3000/deck) |
| Valuation model | [localhost:3000/valuation](http://localhost:3000/valuation) |
| Executive brief | [localhost:3000/one-pager](http://localhost:3000/one-pager) |
| Driver PWA | [localhost:5173](http://localhost:5173) |
| Worker pass | [localhost:5174](http://localhost:5174) |
| API readiness | [localhost:4000/ready](http://localhost:4000/ready) |

## Walk through the seeded shift

1. Open the seeded demo on the three app surfaces. The default driver is `driver-01` and the default passenger is `worker-001`.
2. Pick the current Chakan night-shift trip in Operations and verify the escort. In the driver app, refresh the roster if you need the latest escort status.
3. Show the rotating code in Worker Pass. Scan it in the driver app or tap the assigned passenger. Driver boards in a bounded window around the scheduled trip.
4. On a second device or in airplane mode, scan from an already open roster, reconnect and inspect the queue. The installable static shell runs in a production Vite build. The camera, location and installability require a secure context such as HTTPS or localhost.
5. Start GPS once boarding puts the trip in progress. Record each boarded protected passenger’s safe drop, arm completion, then finish the trip.
6. Reconcile the factory roster in Operations. The CSV headers are `employeeCode,punchedAt,present`. Use an ISO instant with an explicit offset and a literal `true` or `false`. A closed trip needs positive GPS distance and a verified boarded ride for an attendance-linked ledger entry. The seeded worker IDs are synthetic.

The default worker fixture is tied to a seed-generated service date and trip. A worker with no booking receives an empty pass. Rerunning the seed preserves existing records and adds the latest dates. The previous day has a completed outbound fixture and a scheduled return fixture suitable for reconciliation.

## API and roles

Bearer JWTs are short lived and tenant-scoped. A local administrator can provision one with `pnpm --filter @shramik/api auth:issue` followed by a JSON object containing `sub`, `role`, and applicable `clusterId` and `factoryId`. Run the issuance command on a trusted host. The unauthenticated demo issuance endpoint is available only when `DEMO_ENABLED=true`; it uses Chakan fixture identities. Set that variable to `false` on shared environments.

- `SUPER_ADMIN` manages clusters. `INDUSTRIAL_PARK_OPERATOR` manages its cluster and verifies escort. `FACTORY_HR_ADMIN` can optimize and reconcile for its own factory.
- `FLEET_VENDOR` views assigned fleet trips. `DRIVER` boards assigned passengers, publishes telemetry, records safe drops and completes assigned trips. `WORKER` receives their own pass and can confirm, cancel or check location through the simulator.
- `GET /api/v1/clusters/:clusterId/overview?date=YYYY-MM-DD&cursor=...` returns a paginated operations view. `POST .../optimize-trips` takes `shiftType` and `serviceDate`.
- `POST /api/v1/trips/:tripId/sync-offline-boardings` takes `{events:[{scanId,scannedAt,token}]}` or assigned-worker taps using `workerId` in place of `token`. Outcomes are reported per event.
- `WS /ws/telemetry/:tripId` accepts subprotocols `shramik.v1` and `bearer.<JWT>`. Driver messages contain `lat`, `lng`, `at` and `accuracyMeters`. Subscriptions are in-process and scoped by trip.
- `POST /api/v1/integrations/biometric-attendance` takes `factoryId` plus either `records` or `csv`. Attendance evidence must fall from two hours before to four hours after the scheduled inbound gate arrival. Return reservations use the linked outbound shift window. Conflicting evidence is reported and withheld. The API never asks for or retains a biometric template.
- For real WhatsApp callbacks, configure `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and `WHATSAPP_GRAPH_VERSION`. The public callback endpoint validates Meta signature and phone ID. Supply only test account credentials when validating the integration.

## Verification

```powershell
pnpm typecheck
pnpm test
pnpm build
$env:TEST_DATABASE_URL = $env:DATABASE_URL
pnpm --filter @shramik/api test
```

The last command executes seeded integration tests that write disposable test trips. Run it only against a dedicated fixture database. GitHub Actions migrates, seeds and tests clean PostGIS and Redis containers on pushes and pull requests.

## Delivery notes

- [Capability note](docs/CAPABILITY-NOTE.md)
- [Prompt for an independent LLM stress test](docs/LLM-STRESS-TEST.md)

| Investor deliverable | Download | Reference |
| --- | --- | --- |
| Pitch deck | [PowerPoint (.pptx)](docs/gtm-investor-suite/Shramik-Transit-Investor-Deck.pptx) | [Deck outline](docs/gtm-investor-suite/pitch-deck.md) |
| Valuation model | [Excel (.xlsx)](docs/gtm-investor-suite/Shramik-Transit-Valuation.xlsx) | [Model assumptions](docs/gtm-investor-suite/valuation-model.md) |
| Executive one-pager | [PDF (.pdf)](docs/gtm-investor-suite/Shramik-Transit-Executive-Brief.pdf) | [HTML brief](docs/gtm-investor-suite/executive-one-pager.html) |
