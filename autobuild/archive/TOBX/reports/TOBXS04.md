STATUS: DONE

# TOBXS04 · Readiness route `GET /api/health/ready`

Built:
- `packages/server/src/health/facts.ts` (new): `gatherReadinessFacts(deps?)`, which never rejects. Its seams are `checkRole`, `ping`, `openQueue`, `env`, `now` and `deadlineMs` (default 5,000). It reuses `assertSafeDbRole`/`pingDb`/`UnsafeDbRoleError` from `@erp/db`, `dispatchConfigured`/`dispatchDatabaseIds`/`openQueue` from `@erp/db/queue` (`stats()` and `failures.list({state:'open',limit:100})`), `refusalApplies` from `domain.ts` and `scrubError`. It does not write a second database check, queue count, token comparison or production predicate.
- `routes/health.ts`: `readinessRouteWith(gather, now)` (name `health-ready`, stage `open`, one `createReadinessCache` per app). The codes go only to the caller who passes `secretMatches(givenSecret(...))` from `routes/cron.ts`, which is unchanged. Every answer has `cache-control: no-store`.
- `routes/index.ts`: `export const readinessRoute = readinessRouteWith()`, listed right after `healthRoute`.
- `domain.ts`: `refusalApplies` is exported.
- Tests: `packages/server/test/health/ready-route.test.ts` (20 tests) and `packages/server/test/isolation/health-ready.test.ts` (the TOBX K1 case).

## Done when

- `pnpm verify` exits 0: it ran in full and printed `Tests 32493 passed | 30 skipped`, `verify: ok in 826.2 s`, `exit=0`.
- Plan checks 1 to 3:
  - check 1 (`test -f` of both files) exits 0;
  - check 2 (the stub-gather route on a bare Hono app with `CRON_SECRET=tobx-check-secret`) exits 0 with no output;
  - check 3 (the real gather with `.env.test`) exits 0. The facts it printed were `{"database":"ok","migrationsPending":null,"queueLagSeconds":424,"deadJobs":9,"missingConfiguration":[]}`.
- `pnpm test packages/server/test/health packages/server/test/request-path/health.test.ts`: `Test Files 3 passed (3)`, `Tests 41 passed (41)`.
- `pnpm test:contract packages/server/test/isolation/health-ready.test.ts`: `Tests 1 passed (1)`.
- `pnpm kpi:k1 --gate`: exit 0 after 95 s, with `K1: 0 leaks (1498 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`.
- Check 8 (only the owned files changed) exits 0. The grep for `readinessRoute` in `routes/index.ts` also passes. `pnpm check:licences` printed `licences ok: 770 packages`.

## Deviations

- `refusalApplies` gets an optional `env` parameter (default `process.env`) besides the export. Every existing caller reads exactly what it read before. Without it, the `env` seam of `gatherReadinessFacts` would decide "production" from `process.env` while reading the missing settings from the given environment. Recorded in `docs/DECISIONS.md`.
- The queue read closes its queue at the deadline if the queue is already open, and otherwise as soon as a late opener answers. This way a read that hangs after opening does not keep its pool either. `close` gets `{ timeoutMs: 1000 }`, the value the staff jobs procedures use. Recorded in `docs/DECISIONS.md`.
- The default `ping` and `checkRole` read `process.env`. The `env` seam covers the settings and the queue's configuration and URLs; the brief lists the role check and the ping as seams of their own.

## Skipped

- None. No live account is needed.

## Rule 14 / 15

- Nothing generic was implemented; it is platform glue over existing code, so no package search was made. Nothing was ported or copied, so `THIRD_PARTY.md` is unchanged.

## UI deferred

- None. This step is an API route only.
