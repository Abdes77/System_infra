# TWS9: closing merge of `main` (25 December 2026)

Merged: `origin/main` f4948a84c into b3ef62b13, merge commit 1a70614d9. What was changed after it stands in the commit that holds this report. Not pushed. The independent review is `autobuild/reports/TWS9merge.review.md`, written after this; until it exists `node tools/checks/frozen.mjs --reviewed` fails on that one file.

For the reviewer: the frozen file both sides changed is `docs/contracts/tenancy.md`, the only one. The review must name it by this full path.

## Conflicts (29 files)

| File | Resolved |
| --- | --- |
| `autobuild/UI_DEFERRED.md`, `docs/HOWTO.md`, `docs/KPI_LOG.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | both sides, main's part first |
| `docs/BUILD_REPORT.md` | sections of both; in the suite table main's lines, also where git took ours without a conflict (`test:e2e`, `check:selftest`, `kpi:k5` to `k7`, `frozen:reviewed`); our rows `kpi:payments` and the four `signin:*` stay, the latter with the seconds of main's entries |
| `autobuild/kpi.json`, `docs/acceptance/suites.json` | main's; then K1, K2 and KWS20 measured, and the entry `kpi:payments` added by its own run |
| `packages/api-contract/test/contract.test.ts` | main's title with `payments.tenant` after `ai.builder`, where the list has it |
| `packages/db/src/contract.ts` | the functions of both inside the one interface, then the types of both |
| `packages/db/src/platform-api.ts`, `packages/db/src/schema/platform.ts`, `packages/db/src/tenant-tables.ts` | both |
| `packages/db/test/client-role.extras.json`, `packages/db/test/tenant-rows.ts` | both |
| `packages/db/test/tenant-tables.test.ts` | both; 67 keep (main 64, ours 3), 62 without the five counted apart |
| `packages/server-admin/src/procedures/delete.ts` | main's: `deleteTenant` moved to `lifecycle/delete.ts`; our statement went there with it |
| `packages/server-admin/src/restore/outside.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts` | both |
| `packages/server/src/cron.ts` | main's order, `doorCleanJob()` before `feedExpireJob()`; the rates fetch stays last and its comment stands once |
| `packages/server/src/jobs/index.ts`, `packages/server/src/notifications/kinds.ts`, `packages/server/src/notifications/locales/en.json` | both |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | main's lists with `payments.tenant` |
| `packages/server/test/isolation/client-functions.test.ts`, `packages/server/test/isolation/world.ts` | both |
| `tools/accept/suites.json` | main's limits or lower, see "Acceptance time" |
| `tools/contract-frozen.json` | made again by `pnpm contract:record` |

`autobuild/tracks/part-*.json`: this branch had changed none, so main's stand. `pnpm-lock.yaml`: joined by git; `pnpm install` and `--frozen-lockfile` leave it alone.

**Files both sides changed that git joined without a conflict** (19, among them `THIRD_PARTY.md`, `docs/ARCHITECTURE.md`, `docs/contracts/tenancy.md`, `features.ts`, `procedures/audit.ts`, `vitest.config.ts`, `tools/checks/pins.mjs`, `tools/dev/stack.mjs`): for 16 of them the difference to main equals what this branch had changed, line for line. In the documents no line of either side is missing (compared as sorted lines) and no long line stands more often than on either side.

**Frozen contract.** Main's own merge lines name our old second parent (371461f1) since, and a hash can be a merge parent once. As T19A, TAB1 and T11F did, our merge line of 24 December became a change record (same hash 5c44baad, text unchanged) and the new merge line follows it. Both stand in the new section at the end of `docs/DECISIONS.md`. The section of 24 December says that `tenancy.md` lists the functions `payment_account_*`: it does not, and never did (only `door_*`). Not changed here.

## Files that differ from both sides beyond joining

| File | What | Shown by |
| --- | --- | --- |
| `packages/server-admin/src/lifecycle/delete.ts` | removes `platform.payment_accounts`, after the tenant's lock | `export-delete.test.ts`: with the line taken out, 2 of 20 cases fail on the foreign key `payment_accounts_tenant_id_fkey` |
| `packages/server-admin/test/export-delete/export-delete.test.ts` | new case: an account stored while the deletion runs is removed, or refused with `TENANT_NOT_FOUND` | itself |
| `packages/server/src/sites/door/request.ts` | `new URL` in a try instead of `URL.canParse` | order of the board; `test/sites` passes; the fault itself (a process that ran for long) is not reproduced |
| `packages/server/src/sites/door/browser/ticket.ts` | `void fresh()` | main's lint rule `noFloatingPromises`, now for all code |
| `tools/kpi/payments.mjs` | `types: JSON_TYPES` | order of the board, check `json-types` |
| `packages/server/test/tenant-payments/prepare.test.ts`, comment of `amounts.ts` | the twelve currencies have two digits here and at Stripe | itself |
| `docs/ARCHITECTURE.md`, "Tables and platform functions" of the track | deletion, restore and export after main's change | - |

## What main asks of new code

- **Fingerprint (`whole.ts`)**: `platform.payment_accounts` has its entry in `world.ts` (the whole row, by tenant); the tenant tables are read from the catalog. Nothing of the track is in `NOT_COMPARED`. `platform.payment_account_owners` does not exist (an earlier draft of 4530). `platform.door_marks` names no tenant.
- **JSON**: the track writes one document itself, `tenant.payments.lines` (`prepare.ts`, `JSON.stringify` for `$8::jsonb`). The table asks for an array (`payments_lines_check`), so a second encoding was never stored, and `open.ts` reads it as before. Events, refunds and accounts have no json column. Audit and outbox go through `commitChange`.
- **Money**: no `Intl` and no `/100` in the product code of the track; it shows no sum. The amounts go to Stripe and are compared as they are: right for the twelve currencies. Money in another currency than ours stays in Stripe's units (types and texts say "minor units"); it can only come if Stripe takes a currency we did not ask for. A screen that shows `receivedMinor` must know this. The stand-in's own pay page divides by 100 (`tools/stripe-mock`, as main's billing page does).
- **Tenant first**: the track has no staff procedure. `payment_account_put` takes the tenant's row before the accounts; `payment_account_set` holds one account row and waits for nothing else.
- **`fc.assert`, lists paged by a time**: the track has neither.
- **Deletion, export, restore**: see above; an export holds the three tenant tables, not the account; a restore keeps all four.

## Acceptance time

`kpi:payments` (280 s) fits: core 12,600 of 12,600 s, all 15,855 of 16,200 s, 111 suites (main 110 and ours). 15 limits are lower than main's, none is higher; each is at least 1.5 times the longest time known (list with times: `docs/DECISIONS.md`). Three limits this track had lowered are back at main's, because main has measured longer times since. `kpi:payments` itself has 1.26 times its longest reading (222.5 s); 1.5 times would be 334 s, 54 s more than there are. There is no room left for the next core suite.

## Readings (4 CPUs, one vitest or KPI run at a time)

| Command | Exit | Seconds | Result |
| --- | --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | 2 | |
| `pnpm db:setup && pnpm db:migrate` | 0 | 9 | no database refused 4530 to 4533 |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` (together, last run) | 0, 0, 0 | 31, 30, 79 | the first run had failed on lint (1, repaired) and on the record line |
| tests: `packages/db`, `packages/api-contract` | 0 | 109 | 4,374 passed |
| tests of server: tenant-payments, procedures payments and audit, sites, images, notifications, network, request-path, billing, email | 0 | 279 | 1,875 passed |
| tests: server-admin export-delete, lifecycle, restore, cron, logs; server jobs, background, shutdown, money, totals | 0 | 168 | 990 passed |
| tests: the rest of server-admin; server webhooks, schedule, front-door, auth | 0 | 209 | 2,826 passed, 8 skipped |
| tests: server procedures, billing-stage | 0 | 147 | 1,227 passed |
| tests: `tools/accept`, `tools/kpi/test` payments and kws9, stripe-mock, build, checks | 0 | 21 | 826 passed |
| tests: `tools/test`, `tools/db`, config, money, jobs | 0 | 113 | 5,051 passed, 3 skipped |
| export-delete with the new case | 0 | 17 | 30 passed |
| `pnpm kpi:k1 --gate` | 0 | 283 | 0 leaks in 3,924 cases; 133 of 133 tables, 310 of 310 procedures, 73 of 73 jobs. **Missed on time (240 s), complete run passed** |
| `pnpm kpi:k2 --gate` | 0 | 101 | 24,131 of 24,131. **Missed on time (100 s), complete run passed** |
| `node tools/kpi/payments.mjs --only KWS20 --gate` | 0 | 207 | all five counts 0 |
| `pnpm accept:run --only kpi:payments` | 0 | 199.9 | all five counts 0 |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 | |
| `node tools/checks/frozen.mjs --reviewed` | 1 | 1 | only the review of this merge is missing |

The isolation suite ran as part of K1. None of the known red tests of main that were in these runs failed.

## Red on main too

- Suite `standby` (`pnpm test tools/standby/test`): 1 of 363 fails, `pg-local.slow.test.ts`, "creates every role with the attributes of design 2.3": it does not know the role `erp_finder_import`, which main's `tools/db/lib.mjs` makes. The folder equals main's. Not repaired; for the keeper.
- `node tools/checks/report.mjs` (no part of `pnpm check`): 4 lines (`K3`, `kpi:k3`, `staff-roles`, no row for `ai:actions`); main alone has the same four and four more.

## Not verified

- `pnpm verify` as a whole and `pnpm test:e2e`: run by the track session after the review.
- Nothing against the real Stripe (`docs/HUMAN_TODO.md`, 12.TWS9-1).
- K3 to K7 were not measured again on the merged tree; main's readings stand.
- The lowered limits were timed here only, and one container of main was up to twice as slow; GitHub does not run the acceptance suites.

## Changed after this report (the track session, 25 December 2026)

`kpi:payments` left the acceptance list (order 764) and all limits are main's again: `tools/accept/suites.json` equals f4948a84c. The section "Acceptance time", the table row about that file and the reading through `accept:run` above describe the state before. The reading of KWS20 stands; it is taken by `node tools/kpi/payments.mjs --only KWS20 --gate`.
