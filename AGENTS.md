# Repository operating rules

Preserve tenant isolation, worker safety and accounting consistency. Run checks in a local or dedicated synthetic environment. Record commands and their actual outcomes. Commit trailers are `Verified: <command> -> <result>` and `Unverified: <claim>`. Confirm any push, deployment, publication, message, PR, deletion, history rewrite or shared database write before doing it unless the user already authorized it for the current task. For broad codebase searches use a subagent and read the result. Have a verifier independently rerun reported checks when available.

The original contract below is the target specification. Consult the capability note and verification results for the current implementation and limits.

# PROJECT: SHRAMIK-TRANSIT (INDUSTRIAL MICRO-TRANSIT OS & INVESTOR SUITE)
Act as a Principal Full-Stack Architect, Mobility Systems Engineer, Design Engineer, and Venture Strategy Director. Build a production-grade, multi-tenant B2B2E Industrial Micro-Transit & Blue-Collar Commute Platform designed for Indian manufacturing clusters (e.g., MIDC, SIPCOT, IMT, GIDC), alongside a best-in-class Investor & Enterprise GTM Suite (Interactive Pitch Deck, Dynamic Valuation & Unit Economics Model, and Executive One-Pager).

The platform connects residential worker clusters ("Virtual Pickup Hubs") to factory gates using pooled micro-transit (e-rickshaws, 7–13 seater vans, mini-buses), featuring split employer-employee subsidies, biometric/shift-roster sync, low-literacy QR/WhatsApp boarding, and automated vendor billing.

---

# EXECUTION RULES (CRITICAL)
- Build and verify the entire codebase incrementally across Milestones 1 through 6 without stopping early to propose plans or ask confirmation questions.
- Write complete, production-ready implementations with zero `TODO` stubs, mock placeholders, or truncated files.
- Reuse existing workspace packages (`@shramik/shared-types`, `@shramik/routing-engine`) and existing Prisma/Fastify patterns rather than creating duplicate abstractions.
- Enforce multi-tenant row-level isolation (`factoryId` and `clusterId`) and RBAC (`SUPER_ADMIN`, `INDUSTRIAL_PARK_OPERATOR`, `FACTORY_HR_ADMIN`, `FLEET_VENDOR`, `DRIVER`, `WORKER`) across all database queries, REST routes, and WebSocket channels.
- Save the Project Contract & Execution Rules into a root `AGENTS.md` file so future agent turns maintain strict architectural alignment.

---

# MONOREPO & TECH STACK CONTRACT
- **Monorepo:** Turborepo (`apps/web-admin`, `apps/driver-pwa`, `apps/worker-lite`, `services/api`, `packages/shared-types`, `packages/routing-engine`, `docs/gtm-investor-suite`).
- **Backend (`services/api`):** Node.js, TypeScript, Fastify, Prisma ORM, PostgreSQL 16 + **PostGIS** (`geography(Point, 4326)` and `LineString`), Redis + BullMQ, `@fastify/websocket`.
- **Frontends & Fluid Design System:**
  - `apps/web-admin`: Next.js (App Router), TypeScript, Tailwind CSS, Shadcn/UI, **Framer Motion (`motion`)**, **Lenis** smooth scroll, **Recharts / Tremor** for interactive financial/ESG charts, and **Leaflet / Mapbox GL JS** with custom animated SVG vehicle markers and glowing route polylines. Includes `/investor-deck`, `/valuation-model`, and `/one-pager` routes alongside the live operations command center.
  - `apps/driver-pwa`: Offline-first React + Vite PWA, IndexedDB (`idb`) sync queue, `html5-qrcode`, Framer Motion tactile micro-interactions, haptic feedback hooks, and vernacular audio/icon UI.
  - `apps/worker-lite`: Ultra-lightweight (<100KB) mobile web pass + WhatsApp webhook simulator, dynamic TOTP QR badge, smooth spring transitions, and vernacular toggle (`en`, `hi`, `mr`, `ta`).

---

# FLUID UI & DESIGN EXCELLENCE SPECIFICATION (MANDATORY ACROSS ALL APPS)
1. **Aesthetic Direction & Typography:**
   - **Operations & Investor Suite (`web-admin`):** Editorial industrial-precision theme—deep obsidian/slate surfaces (`#0B0F17`) paired with crisp alabaster cards (`#F8FAFC`) in light mode, warm safety-amber (`#F59E0B`) primary accents, emerald (`#10B981`) verified/EV indicators, and crimson (`#EF4444`) safety alerts. Use `Plus Jakarta Sans` / `Inter` for display, `JetBrains Mono` for tabular financial numbers, license plates, and telemetry timestamps.
   - **Field Apps (`driver-pwa` & `worker-lite`):** Daylight-readable high-contrast surfaces (>7:1 WCAG AAA contrast), oversized 56px+ tactile touch targets, animated progress rings, and fluid bottom-sheet drawers.
2. **Fluid Motion & Micro-Interactions:**
   - Implement shared layout transitions (`layoutId` tab pills, smooth card expansions, staggered KPI reveal animations, spring-physics drawers, and live pulsing radar rings on active vehicles).
   - Zero layout shift (CLS = 0): skeleton shimmer loaders during async fetches, optimistic UI updates on QR scans and route optimizations, and silky 60fps map pan/zoom interpolation for live WebSocket GPS coordinates.

---

# MILESTONE 1: MONOREPO SCAFFOLD, INFRASTRUCTURE & SHARED TYPES
1. Initialize the Turborepo directory structure with all workspaces (`apps/web-admin`, `apps/driver-pwa`, `apps/worker-lite`, `services/api`, `packages/shared-types`, `packages/routing-engine`, `docs/gtm-investor-suite`), root `package.json`, `turbo.json`, and shared `tsconfig.base.json`.
2. Create `docker-compose.yml` running `postgis/postgis:16-3.4` (port 5432, database `shramik_transit`) and `redis:7-alpine` (port 6379), plus `.env.example` with all required database, Redis, TOTP, and JWT secrets.
3. In `packages/shared-types`, define and export complete TypeScript enums, Zod validation schemas, and DTO interfaces for:
   - Roles (`SUPER_ADMIN`, `INDUSTRIAL_PARK_OPERATOR`, `FACTORY_HR_ADMIN`, `FLEET_VENDOR`, `DRIVER`, `WORKER`)
   - Shifts (`MORNING_0600`, `AFTERNOON_1400`, `NIGHT_2200`)
   - Vehicle types (`E_RICKSHAW`, `TEMPO_TRAVELLER`, `MINI_BUS`, `EV_VAN`) with seating capacities and CO2 emission factors (kg CO2/km)
   - Booking/Boarding statuses (`SCHEDULED`, `BOARDED`, `NO_SHOW`, `DROPPED`)
   - Offline QR signed payload schema, WebSocket GPS telemetry event types, and Financial/Valuation scenario parameters.
4. Ensure workspace dependency installation and TypeScript compilation succeed across all packages.

---

# MILESTONE 2: PRISMA SCHEMA, POSTGIS MIGRATIONS & INDIA INDUSTRIAL SEED
1. In `services/api/prisma/schema.prisma`, implement the complete relational + geospatial schema:
   - `IndustrialCluster` (e.g., Chakan MIDC Phase II, boundary polygon)
   - `Factory` & `FactoryGate` (shift definitions, subsidy policy: `employerSubsidyPercent`, `maxSubsidyCapInr`, `requireAttendanceSync`, gate coordinates)
   - `Worker` (`employeeCode`, `contractorName` supporting third-party labor contractors, `phone`, `preferredLanguage`, `gender` for night-shift escort rules, `homeLocation` via `Unsupported("geography(Point, 4326)")`, `qrBadgeToken`, `walletBalanceInr`, `assignedShiftId`, `factoryId`)
   - `VirtualStop` (landmark name, vernacular names JSON, `location` Point, `geofenceRadiusMeters` default 100, `clusterId`)
   - `FleetVendor`, `Vehicle` (registration number, type, `seatCapacity`, `isEv`, `vendorId`), and `Driver` (phone, license number, `licenseExpiry`, `kycVerified`, `bgCheckVerified`)
   - `RouteCorridor` & `Trip` (`plannedPath` LineString, `shiftType`, `scheduledDeparture`, `status`, `requiresSecurityEscort`, `escortVerifiedAt`, `actualDistanceKm`)
   - `BookingAndBoardingLog` (`tripId`, `workerId`, `pickupStopId`, `dropGateId`, `status`, `boardingMethod` [`QR_SCAN` | `DRIVER_TAP` | `GEOFENCE`], `boardedAt`, `employerSubsidyInr`, `workerCopayInr`, `attendanceVerified`)
   - `LedgerEntry` (double-entry subsidy & vendor payout ledger preventing ghost-trip billing)
   - `SafetyIncident` (`SOS` | `ROUTE_DEVIATION` | `NIGHT_ESCORT_MISSING`, coordinates, resolved status).
2. Generate the Prisma migration and write raw SQL migration steps enabling `CREATE EXTENSION IF NOT EXISTS postgis;` plus GIST spatial indexes on `Worker.homeLocation`, `VirtualStop.location`, `FactoryGate.location`, and `RouteCorridor.plannedPath`.
3. Create `services/api/prisma/seed.ts` seeding a realistic Indian industrial cluster:
   - Cluster: `"Chakan MIDC Phase II, Pune"`
   - 3 Factories (`Bharat Auto Components Ltd`, `Sahyadri Precision Tools`, `Deccan EV Assembly`) with distinct subsidy policies (100%, 80%, and 75% + ₹10 worker co-pay)
   - 2 third-party labor contractors (`Om Sai Manpower`, `Shivneri Industrial Services`)
   - 8 realistic residential `VirtualStop` hubs (Bhosari Chowk, Moshi Phata, Talegaon Station Road, Alandi Phata, etc.) with accurate Pune/Chakan coordinates
   - 150 Workers distributed across those clusters (including 35 female workers on `NIGHT_2200` shifts)
   - 3 Fleet Vendors, 12 Vehicles (mix of E-Rickshaws, 13-seater Tempo Travellers, and EV Vans), 12 KYC-verified Drivers, and 2 days of scheduled/completed shift trips.

---

# MILESTONE 3: ROUTING ENGINE & FASTIFY REST / WEBSOCKET API
1. In `packages/routing-engine`, build and export pure, deterministic TypeScript + PostGIS query modules:
   - **Virtual Stop Generator (`clusterWorkersIntoVirtualStops`):** Uses PostGIS `ST_ClusterDBSCAN(homeLocation::geometry, eps := 0.0045, minpoints := 4)` grouped by `clusterId` and `shiftType` to cluster worker homes and snap centroids to nearest `VirtualStop` hubs.
   - **CVRP Shift Batching Heuristic (`generateShiftTrips`):** Pools workers across neighboring factories in the same `IndustrialCluster` within +/- 30 min shift windows, assigns them to available `Vehicle` capacities (targeting >80% occupancy, max 15-min detour cap), and orders `VirtualStop` -> `FactoryGate` waypoints.
   - **Night-Shift Female Safety Guard (`enforceNightShiftSafety`):** Automatically flags any trip between 20:00 and 06:00 carrying >=1 `FEMALE` worker with `requiresSecurityEscort = true`, and blocks `COMPLETED` status transitions unless `escortVerifiedAt` and safe-drop confirmations exist for every female passenger.
2. In `services/api`, implement full Fastify routes with Zod validation and tenant RBAC middleware:
   - `POST /api/v1/clusters/:clusterId/optimize-trips`: Runs DBSCAN + CVRP and persists `Trip` + `BookingAndBoardingLog` records.
   - `POST /api/v1/trips/:tripId/board` & `POST /api/v1/trips/:tripId/sync-offline-boardings`: Validates rotating TOTP QR tokens, resolves offline duplicate scans idempotently, and records boarding method.
   - `WS /ws/telemetry/:tripId`: Ingests driver GPS pings, computes live distance traveled, checks `ST_DWithin(currentPoint, plannedPath, 500)` to auto-create `ROUTE_DEVIATION` incidents, and broadcasts live ETA updates.
   - `POST /api/v1/integrations/biometric-attendance`: Accepts factory punch-in CSV/JSON logs, reconciles `attendanceVerified` on `BookingAndBoardingLog`, releases return-trip seats for absent workers, and writes verified payouts to `LedgerEntry` (calculated strictly from verified boardings + GPS distance).
   - `POST /api/v1/webhooks/whatsapp`: WhatsApp Cloud API webhook state machine handling vernacular/numeric replies (`1` = Confirm Ride, `2` = Cancel Ride, `3` = Live Van Location & ETA).

---

# MILESTONE 4: FLUID FRONTEND APPLICATIONS (`web-admin`, `driver-pwa`, `worker-lite`)
1. `apps/web-admin` (Next.js App Router + Tailwind + Shadcn/UI + Framer Motion + Leaflet):
   - **Fluid Command Navigation:** Seamless animated sidebar/top-nav switching between Operations Command Center and the Investor/GTM Suite with `layoutId` active indicators and smooth page transitions.
   - **Live Fleet & Safety Command Map:** Renders `VirtualStop` hubs, `FactoryGate` pins, smoothly interpolated live WebSocket vehicle markers, glowing route polylines, and real-time `SOS` / `ROUTE_DEVIATION` alert drawers.
   - **Shift Roster & Route Optimizer:** Interactive slider/trigger for `optimize-trips` by `IndustrialCluster` + `ShiftType`, animated vehicle occupancy gauges (>80% target), and night-shift escort verification badges.
   - **Subsidy & Anti-Leakage Ledger:** Displays employer subsidy vs. worker co-pay split, ghost-trip savings (unverified vs. biometric-verified rides), and Scope-3 CO2 savings from EV/pooled trips, plus an interactive CSV Biometric Attendance Upload modal.
2. `apps/driver-pwa` (Offline-First React + Vite PWA):
   - Fluid, daylight-readable outdoor UI with Hindi/Marathi/Tamil/English voice/icon labels and spring-animated bottom sheets.
   - **Offline Boarding Queue:** Integrates `html5-qrcode` camera scanner + 1-tap passenger avatar fallback; stores signed boarding events in IndexedDB when offline with an animated sync status pill and automatic background flush when online.
   - **Night-Shift Escort Checklist & Trip Controls:** Enforces security escort check-in and female worker safe-drop confirmation before unlocking the slide-to-complete "End Trip" control.
3. `apps/worker-lite` (<100KB Mobile Boarding Pass + WhatsApp Simulator):
   - Displays driver photo, high-contrast vehicle license plate, pickup `VirtualStop` landmark directions, live ETA countdown ring, and an auto-refreshing TOTP QR boarding pass.
   - Includes a fluid slide-over **WhatsApp Bot Simulator** drawer so demo users can send `1`, `2`, or `3` as any seeded worker and watch the webhook response animate in real time.

---

# MILESTONE 5: BEST-IN-CLASS PITCH DECK, VALUATION MODEL & EXECUTIVE ONE-PAGER
Build these three institutional-grade deliverables both as interactive, fluid web experiences inside `apps/web-admin` (accessible without login via `/deck`, `/valuation`, and `/one-pager` with 1-click PDF/Print & CSV export) AND as standalone clean Markdown/HTML artifacts in `docs/gtm-investor-suite/`:

1. **Interactive Investor Pitch Deck (`/deck` + `docs/gtm-investor-suite/pitch-deck.md`):**
   - Full-bleed, keyboard-navigable (`←`/`→`), Framer Motion animated 12-slide institutional presentation covering:
     1. **Title & Thesis:** Solving India's ₹38,000 Cr ($4.5B+) Blue-Collar Industrial Commute Bottleneck.
     2. **The Problem:** 2–3 hr daily worker exhaustion, 30–60% factory attrition, and 45% empty-seat vendor leakage in MIDC/SIPCOT/IMT clusters.
     3. **Why Incumbents Fail:** White-collar sedan economics (MoveInSync/Routematic) vs. low-literacy, contractor-heavy, shift-synchronized factory reality.
     4. **The Solution ("Shramik-Transit OS"):** Cluster-to-Gate Virtual Hubs + Multi-Factory Pooling + Biometric-Linked Subsidy Ledger.
     5. **Product Architecture & UX Moats:** Live interactive preview cards of WhatsApp/QR Worker Pass, Offline Driver PWA, and Women Night-Shift Safety Guard.
     6. **Market Sizing (TAM / SAM / SOM):** Bottom-up sizing across India's 45M+ manufacturing & industrial corridor workforce (focusing on top 25 industrial clusters: Pune-Chakan, Chennai-Sriperumbudur, NCR-Manesar, Ahmedabad-Sanand, Bengaluru-Peenya).
     7. **Business Model & Unit Economics:** Hybrid SaaS (₹250/worker/mo) + Managed Micro-Transit Take-Rate (15%) + EV Fleet Financing/Carbon Credits; showing >85% seat utilization lifting contribution margin from 8% to 28%.
     8. **Go-To-Market Playbook:** Land-and-Expand inside a single industrial park (anchor OEM -> Tier-1 suppliers -> shared park pool).
     9. **Competitive Landscape:** 2x2 Matrix (Asset-Light vs. Fleet-Heavy × White-Collar vs. Blue-Collar Industrial).
     10. **Traction & Pilot Roadmap:** 90-day Chakan MIDC pilot blueprint (3 plants, 1,500 workers, 18% attrition drop, ₹14L/mo factory savings).
     11. **Financial Projections (FY27–FY31):** Revenue, Gross Margin, EBITDA, and Active Workers trajectory.
     12. **The Ask & Use of Funds:** Seed / Pre-Series A capital allocation across engineering, cluster launch teams, and EV OEM partnerships.

2. **Interactive Valuation & Unit Economics Model (`/valuation` + `docs/gtm-investor-suite/valuation-model.md`):**
   - Live interactive financial & DCF + Venture Method valuation simulator with real-time sliders, sensitivity tables, and Recharts visualizations:
     - **Interactive Inputs:** Active Industrial Clusters, Factories per Cluster, Avg Workers per Factory, SaaS Fee/Worker/Mo (₹), Managed Ride Take-Rate (%), Avg Vehicle Occupancy (%), EV Fleet Mix (%), Discount Rate / WACC (%), and Exit EV/ARR Multiple.
     - **Unit Economics Engine (Per Vehicle & Per Worker):** Revenue per seat-km, driver/fuel cost per km, employer subsidy vs. worker co-pay split, net contribution margin per trip, CAC, LTV, LTV:CAC ratio, and Payback Period (months).
     - **5-Year P&L & Cash Flow Statement (FY27–FY31):** Bottom-up ARR, GMV, Gross Profit, OpEx breakdown (R&D, Cluster Ops, G&A), EBITDA, and Free Cash Flow.
     - **Dual Valuation Engine:**
       - *5-Year DCF Valuation* (explicit FCF + Gordon Growth / Exit Multiple Terminal Value with WACC sensitivity matrix).
       - *VC Method & Comparable Multiples Valuation* (benchmarking B2B mobility SaaS & logistics tech multiples: 6x–10x Forward ARR).
     - **1-Click Export:** Download full model assumptions and 5-year projections as `.csv`.

3. **Executive One-Pager (`/one-pager` + `docs/gtm-investor-suite/executive-one-pager.md`):**
   - Crisp, Minto Pyramid-structured, print-ready A4 single-page executive brief tailored for sending to VC Partners and Manufacturing Plant Heads / CHROs.
   - Fits cleanly on one A4 page (`@media print` CSS included) with high-impact KPI callout strip, problem/solution synthesis, Chakan MIDC pilot unit economics snapshot, moat summary, and contact/CTA block.

---

# MILESTONE 6: INTEGRATION TESTS, VERIFICATION & LOCAL RUNBOOK
1. Write comprehensive Vitest integration tests in `services/api/tests/` covering:
   - DBSCAN clustering & CVRP pooling across multiple factories in Chakan MIDC (verifying seat capacity caps and >80% utilization).
   - Night-shift female worker safety rules (verifying trip completion is rejected until escort + safe-drop verification are recorded).
   - Offline QR batch sync idempotency (verifying duplicate offline scans do not double-bill `LedgerEntry`).
   - Biometric attendance reconciliation (verifying absent workers release return seats and flag unverified subsidies).
2. Run typechecks and tests across all workspaces and fix any migration, build, or runtime errors.
3. Write a root `README.md` with exact commands to boot Docker PostGIS/Redis, run migrations + India seed data, start all apps via Turborepo, and access the Operations Dashboard, Driver PWA, Worker Lite Pass, Pitch Deck (`/deck`), Valuation Model (`/valuation`), and One-Pager (`/one-pager`).