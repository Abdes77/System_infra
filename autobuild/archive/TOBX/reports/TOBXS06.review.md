# Review of TOBXS06

## Problems found

1. Low (documentation accuracy): the runbook readiness section said that only
   `Authorization: Bearer <CRON_SECRET>` shows the codes. The route uses `givenSecret` of
   `routes/cron.ts`, which also accepts the header `x-cron-secret`. Changed: one clause added to
   `docs/RUNBOOK.md` ("or the header `x-cron-secret`, as the cron route accepts"). No code change,
   so no test.

## What was checked, no change needed

- Each documented fact against the code: `OPEN_ROUTE_LIMITS` rows and limits, the key (address and
  route, plus hostname with `keyByHost`), no address not counted, `clientIp` (hops from the right,
  `CLIENT_IP_HEADER`, default 1), `tooManyRequests` in `middleware/errors.ts` used by
  `routes/hooks.ts`, `READINESS_CODES` order, limits 600 s / 50, `staff` left out, one page of 100
  failures, the 15 s cache with no second evaluation while pending, 5 s deadlines, parallel queue
  reads, null migrations fact, `health: configuration_missing` log, `no-store`, 200/503,
  `/api/health` answering `503 {ok:false, reason}` under `settingsRefusal`. The runbook section
  names it links to exist.
- Build report: the three "not measured" readings are right by the brief's rule (suites.json
  entries 17:36, 18:08, 18:09 UTC are older than the TOBXS05 commit, 2026-12-17T18:10:24Z); the
  kpi:k1 entry (18:10:24.097Z) is later and its 0 leaks over 1498 cases match `autobuild/kpi.json`;
  KX1 37 tests and the "For the chain session" list match `autobuild/reports/TOBXS05.md`; step
  titles match the plan; no `FABLE_OWED` line for TOBX exists.
- THIRD_PARTY.md: all eight rows were already there with the commit and "owner's own code";
  nothing copied by this step. DECISIONS.md unchanged, its TOBX section intact.
- Only documents changed (no code, no frozen contract file, no UI_DEFERRED or HUMAN_TODO line);
  no line of another track removed.

## Commands run

- The ten checks of TOBXS06 in `autobuild/plan.json`, after the fix: all exit 0.
- `pnpm verify`: exit 0 ("verify: ok in 743.1 s").
