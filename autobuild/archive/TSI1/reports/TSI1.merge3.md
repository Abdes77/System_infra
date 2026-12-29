STATUS: DONE

Third merge of main (ddccbcf63d) into claude/final-build-tsi1-a-e-a: 514e4bcc48 (two parents), pushed. No repair commit was needed after it.

## Conflicts (21 files) and how they were joined: main's entries first, then ours

- **Lists**: `api-contract-admin/src/contract.ts` and `server-admin/src/procedures/index.ts` (`payments`, then `automations`), `server-admin/src/audit.ts` (read-only procedures),
  `config/src/feature-keys.ts` and `features.ts` (`assistant.share`, then our two keys, all off), `db/src/schema/tenant.ts` and `tenant-tables.ts` (`shared_screens`, `shared_screen_opens`,
  then `automation_units`, all `keep`), `db/test/client-role.extras.json`, `db/test/platform/staff-roles.test.ts`, `tools/seed/platform.test.ts`
  (`payments.refunds`, then our two permissions), the two `contract.test.ts` (titles and keys).
- `api-contract-admin/src/roles.ts`: the comment only; the lists of permissions themselves merged without a conflict and hold both sides.
- **Counts** in `packages/db/test/tenant-tables.test.ts`: 75 `keep`, 70 without the feed and the payments (main 74 and 69); the test counts them anew.
- `tools/accept/suites.json`: `minPassed` of `test:a11y` 46 (main's, the larger; ours was 37).
- `docs/acceptance/suites.json`: main's entries, `check:selftest` too (it stands: it passed; it says 243 fixtures, there are 262 now). `test:e2e` and `kpi:k4` merged without a
  conflict and keep this track's readings of 29 December, because main has not run them since the last merge. No suite was run again.
- `autobuild/kpi.json`: main's K1 and K4; this track's nine ids stand after main's. K1 and K4 were not measured on the merged code.
- `docs/ARCHITECTURE.md`, `DECISIONS.md`, `KPI_LOG.md`, `autobuild/FINDINGS.md`: both sides whole, main's first; two lines about this merge in `DECISIONS.md`.

## Wrong together without a conflict

- `packages/server/src/automations/exceptions.json`: main's new schedule `screens.share.expire` was not accounted for (check `automations-registered`). It stands under
  housekeeping: it deletes shares, addresses and notes when their time has come. Nothing else was found.
- Looked at, nothing to do: the parts of the fleet tick (main added none); restore manifest, export columns, isolation inputs and `client-functions.test.ts` (both sides there);
  job accounts (`settles` is new in main, `automations.results` stays `drops`); main's regions: the staff's tick queues in the databases of every region as before and passes over one it cannot
  reach, and `region-sweeps` is green; main's shared test workers: our tests that set hooks run in the isolated projects.
- Migrations 4400 to 4402 are free in main. The local `erp_*` databases were dropped, made and migrated anew (272 files).

## For the reviewer: tenant isolation, sign-in, permissions, decided by hand

1. `packages/api-contract-admin/src/roles.ts`: the comment that says what only `owner` holds.
2. `packages/server-admin/src/audit.ts`: which procedures only read; `payments.refunds.open` and our six.
3. `packages/server-admin/src/procedures/index.ts`, `packages/api-contract-admin/src/contract.ts`: both groups are wired.
4. `packages/db/src/tenant-tables.ts`, `packages/db/src/schema/tenant.ts`: three tables, each `keep`.
5. `packages/db/test/client-role.extras.json`: main's two table grants, our one and our three functions; none that neither side had.
6. `packages/config/src/feature-keys.ts`, `features.ts`: three keys, off.
Merged by git and read against main: `lifecycle/delete.ts` (order after `lockTenant` unchanged) and `lifecycle/export-columns.ts`. Sign-in: nothing decided by hand.

Frozen files: main's only (`tenancy.md`, `permissions.md`, the manifest), as in main; so no `contract:record`. `findings.mjs --report --write`: no change.

## Commands (vitest one run at a time)

| Command | Result |
| --- | --- |
| `pnpm install`, databases anew; `verify.mjs --only typecheck`, `lint`, `check` on the final code; `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | exit 0 each |
| packages/automations, server automations, knowledge, jobs | exit 0, 1,667 passed, 53 files |
| db, api-contract, api-contract-admin, config, tools/seed, tools/checks; also tools/test, i18n, server export and lifecycle-sweep, tools/kpi automations | exit 0, 8,641 passed, 355 files |
| packages/server/test/isolation | exit 0, 4,704 passed, 89 files |
| packages/server-admin/test | exit 0, 3,335 passed, 8 skipped, 223 files |
| also: apps/admin, server regions and billing; server assistant, background, experiments, limits, packages/jobs | exit 0, 1,045 passed, 59 files; exit 0, 2,496 passed, 3 skipped, 109 files |

Red: nothing; the first `check` was red for the schedule above. Skipped, all main's: `jobs.test.ts` (4) and `live/**` (4, real keys) of server-admin, 3 in the last run.
Not run: full `pnpm verify`, the browser suites, the split run, `*.slow.test.ts`, K1, K2, K4. No server was started.
