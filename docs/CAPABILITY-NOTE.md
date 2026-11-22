# Shramik Transit capability note

Shramik Transit is a Chakan pilot implementation with an operations console, driver PWA, mobile worker pass and public investor suite. It targets facility HR, security, fleet vendors and hourly workers handling multiple shifts in the same industrial park.

| Workflow | Capability |
| --- | --- |
| Shift planning | PostGIS DBSCAN groups home points by cluster and shift, then snaps centroids to hubs. The deterministic capacity-constrained heuristic groups riders within a 30-minute shift window, checks estimated 15-minute detour limits and returns the unassigned roster. |
| Driver and worker | An assigned driver can scan a trip-bound rotating pass or tap a roster entry. The PWA persists scans in IndexedDB and retries after reconnection. The worker pass provides four language choices and the WhatsApp simulator uses the same worker-scoped action logic as the webhook. |
| Safety | Dispatch records escort check-in. The trip completion path checks night passengers and safe-drop evidence. GPS deviating more than 500 m from the planned corridor raises an incident. |
| Settlement | Attendance evidence can cancel an unused return reservation. Completed boarded rides with attendance and positive GPS distance qualify for balanced integer-paise ledger entries. The ledger records subsidy, co-pay and vendor payable. |
| Investor suite | A 12-slide deck, editable five-year projection and valuation with DCF, exit and venture methods, and a print-ready executive brief. Market values, investment terms and outcomes are modeled assumptions. |

## Operating limits

The optimizer uses straight-line distance and an assumed travel speed. Utilization, detour and delay need validation against actual road networks, vehicle restrictions and gate dwell times. Reservations and financial entries are application-scoped. Production rollout requires a hardened identity lifecycle, independent multi-tenant isolation review, database policies or equivalent defense in depth, stronger GPS and device provenance, and a retention policy for worker data. The dispatch UI currently subscribes to a selected trip while refreshing the page’s fleet snapshot. Live cross-instance fan-out, shift-end return optimization, invoice disbursement, full emissions accounting and device field trials remain outside the verified scope.

The provider callback uses the configured account. Verify incoming signatures, delivery retries and privacy on a test account before using real worker phone numbers. The offline boarding window and local clock behavior need loss-of-connectivity field testing. Driver GPS, camera, offline installability, printed A4 fit and WCAG AAA require device or browser evidence.
