# Plan review of track TDSN

Three read-only critics, each on opus at high (the completeness critic would have been fable; the
owner's rule of 9 December 2026 keeps every agent off fable): completeness and architecture, step
design, model/effort/cost. Round 1 returned 40 findings (10 MUST); after merging duplicates, 15
items were sent to the planning agent, all applied. `node autobuild/ab.mjs validate`: valid,
0 errors, 0 warnings. A second round was not needed.

Main changes after review:
- `plan.models` is haiku/sonnet/opus (no fable; overrides CHAIN step 3's "four tiers" per the
  9 December rule), so ladder, retry and rescue top out at opus/high.
- The second pack's data moved into TDSNS01, so storage and API tests can tell "row" from
  "no row"; its dark colours must pass 4.5:1 on 12 listed pairs (no exemptions).
- TDSNS08 split into tenant API (08) and staff API (09); independent review is TDSNS10
  (QDSN.7), covering 07-09, with K1/K2 gates.
- Shared global row `platform.design_settings`: every test that touches it goes through
  `withPlatformDesignPack` (advisory lock, restore in finally).
- Two shared tests with hard-coded procedure/permission lists are editable only in the step
  that adds the entry, with the exact edit named; protected in the review step.
- Public routes and isolation-sensitive files are protected in the integrate step (12).
- `GET /api/design/default` gives the platform default to the client app host and the admin
  sign-in page.
- TDSNS02 (the baseline proof of "default equals today") gets an opus review and a browser check.
- TDSNS05 proves class swaps compile identically; px sizes kept.
- Docs (13) before acceptance (14); acceptance runs cheap checks first, blocks instead of
  retrying, timeouts near the suites.json limits, K6 compared with main (shell +5 kB, nav p95
  +15 ms), `pnpm test:pwa` added.
- Models: opus kept on 01, 05, 06, 11 as the spec outline names (quality first).
