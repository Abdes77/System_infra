STATUS: DONE

# TS6CS11: the hourly capacity look

## Built

- `packages/server-admin/src/databases/capacity.ts`: `databaseCapacityTick()`, with the shared rules "90 % full" (`fullness`) and "last open one" (`isLastOpen`, `takesNewTenants`).
- `packages/server-admin/src/fleet/alert-rules.ts` and `locales/en.json`: rule `database_last_open` (exported from `src/index.ts` like its neighbours).
- `packages/server-admin/src/app.ts`: the call after `partsTick`, `TICKS_RESERVE_MS = 3_000` taken from the drain's budget, seam `capacityTick`.
- Tests: `packages/server-admin/test/databases/capacity.test.ts` (new, 18 cases, scratch platform). In test/fleet the rule list, the count of rules evaluated (5 to 6) and the text case name the new rule. `capacityTick: false` added to the cron-route apps without a list of databases in `test/rollouts/tick.test.ts`, `test/fleet/tick.test.ts` and `test/tenant-domain/deploy-mode*.test.ts`.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS11`: exit 0, "the step's new test files take 0.8 s (limit 10 s)", "ts6c-checks cases TS6CS11: ok". `packages/server-admin/test/cron` is unchanged.
- `pnpm verify`, run alone: "verify: ok in 1820.9 s", exit 0. An earlier run failed at typecheck (an interface used as a query row type in `capacity.ts`); repaired before this run.

Verify: exit 0
Rule 14: nothing generic in this step
Decided: the three lines `TS6CS11` at the end of `docs/DECISIONS.md` (Q30.43: the last open database stays open, and a reopened full one closes again unless limits are raised; a missing credential is found by the size read itself and does not count as the call's one database; the `alert-last-open:` cases stand in `capacity.test.ts`). Also: the log line's two numbers are `value` and `limit`; with both limits reached the reason is `tenants`; a database is judged only after its size was read.

Deviations:
- From design 2.12, as the brief asks: the last open shared database of a region is not closed (DECISIONS, Q30.43).
- `alert-last-open:` is in `test/databases/capacity.test.ts`, not in test/fleet: it needs a scratch platform.
- The documents that `ts6c-checks.mjs docs` names for this step (ARCHITECTURE, RUNBOOK) are not written: the brief's "Owns" holds only DECISIONS, and TS6CS15 writes the documents.

Skipped: none

## For the reviewer (staff, a new tenant and the look in the same second)

- The look locks the region's shared rows `for update`, by id, and reads `accepts_new`, the limits and the size again under that lock.
- A sign-up that holds `for share` first: the look waits for its commit. The look first: the sign-up waits, sees the database closed and takes another. The tenant counts are read once before the loop, so a tenant placed in that second is counted an hour later.
- Staff opening a database waits for the look's transaction or goes first and is seen by it. A database opened while still at 90 % is closed again at the next hour, unless it is the last one.
- Two-party deadlock: none found (placement and staff hold one registry row each). A three-party case is conceivable from the SQL but was not reproduced: two looks in one region at once, plus a sign-up whose candidate failed its re-check and keeps that row lock while it takes a lower id. PostgreSQL would abort one of them; an aborted look is reported and runs again in the next hour.
