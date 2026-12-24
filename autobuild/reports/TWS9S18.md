STATUS: DONE

The merge had broken one test, and two places where the tracks had never met were wrong; all three are repaired, each with a test. The full verify is green on the final code.

Verify: exit 0 in 1980 s

## Done when

- **The full verify, exit 0 on the final code**: `bash autobuild/steps/tws9-verify.sh TWS9S18 --new`, last line `VERIFY-END exit 0 in 1980 s`. The first run, before any change, ended with exit 1 after 2167 s: 1 failed test of 85,514 (`packages/server/test/support/staff-member.test.ts`).
- **K1, K2 and KWS20 inside their limits**: `pnpm accept:run --only kpi:k1,kpi:k2,kpi:payments --strict`, exit 0, nothing beside it, after the last change to product code. Only `tools/accept/suites.json` (other suites' limits) and `docs/DECISIONS.md` changed afterwards.

| Suite | Seconds | Limit | Reading |
| --- | --- | --- | --- |
| `kpi:k1` | 204.5 | 240 | 3,469 cases, 0 failed; tables 126 of 126, procedures 297 of 297, jobs 69 of 69 |
| `kpi:k2` | 64.3 | 100 | 19,895 of 19,895 |
| `kpi:payments` | 183.9 | 280 | 1,000 histories, 197 kills, all five counts 0 |

- **`node tools/checks/frozen.mjs --reviewed`**: exit 0, "53 frozen files match the manifest and are reviewed".
- **`node tools/checks/e2e-gate.mjs --reviewed`**: exit 0, "0 recorded exceptions are reviewed".
- **Typecheck, lint and check** (`tws9-par.sh`): all three ok after the code repairs, and again inside the final verify.
- The gate's list of test files was not run by itself; every file of it ran in the full verify.

## What was repaired

1. **Staff members left in the test database** (the merge). `main` asks since T12GS06b that a test file that makes a support session removes its staff member. `procedures/payments.test.ts` did not. The check did not see `isolation/payments.test.ts` and `part-45-payments.test.ts`, which had the same gap; both are repaired too.
2. **The workspace's audit log showed payments to members who may not see them** (found by reading, point 5). `main`'s `audit.list` and its export need `manageMembers`; `payments.*` needs `customize`. A member with the first only could read sums, refunds and what was paid for. The detail of those rows is now `{}` for that member (`packages/server/src/procedures/audit.ts`). This is a permission rule: please review it as one.
3. **A move of a tenant's database raised an alarm for each Stripe event** (point 5). The hook still answers 500, so Stripe sends the event again, but no longer reports it (`packages/server/src/tenant-payments/events.ts`). A lost database is still reported.

The new tests for 2 and 3 were run against the old code as well, and both failed there.

## Time limits

Each suite ran alone, once more. "Longest known" includes the reports of earlier tracks, where the merge had looked at recorded entries and its own runs only. Five limits were too low by the rule and are raised, none above `main`'s.

| Suite | Now | Longest known | Limit before | Limit after | Times longest |
| --- | --- | --- | --- | --- | --- |
| `signin:takeover` | 13.8 | 22.1 | 40 | 40 | 1.81 |
| `signin:routes` | 6.5 | 13.5 | 20 | 25 | 1.85 |
| `signin:existing-sessions` | 6.7 | 13.8 | 20 | 25 | 1.81 |
| `signin:library-facts` | 6.5 | 14.2 | 20 | 25 | 1.76 |
| `workflow-permissions` | 26.2 | 33.5 | 50 | 55 | 1.64 |
| `logs:slow` | 16.2 | 27.8 | 25 | 45 | 1.62 |
| `egress:attacks` | 6.2 | 16.6 | 25 | 25 | 1.51 |
| `regions-messages` | 1.8 | 1.8 | 15 | 15 | 8.3 |
| `records:slow` | 18.4 | 65.9 | 40 | 40 | 0.61 |
| donor `billing-stage:matrix` | 20.6, 20.2 | 20.6 | 60 | 35 | 1.70 |
| donor `rehearse:recovery` | 27.6, 27.0 | 27.6 | 60 | 45 | 1.63 |

`records:slow` does not meet the rule and cannot here: 40 s is `main`'s own limit, and the brief allows none above it. It is 2.2 times today's run. Core stays at 12,600 s, all suites at 16,120 s; no cap changed.

Tests changed:
- `packages/server/test/procedures/payments.test.ts`, `packages/server/test/isolation/payments.test.ts`, `packages/permissions/test/matrix/part-45-payments.test.ts`: `afterAll(removeSupportStaff)`; no case changed.
- `packages/server/test/procedures/audit.test.ts`: one new case (payments, in the list and both files).
- `packages/server/test/tenant-payments/hook.test.ts`: one new case (`read_only` and `moved`: 500, no alarm, nothing stored, the repeat works).
- No test was removed, loosened or skipped.

Met for the first time:
- **Moving a tenant's database**: the three tenant tables are in `packages/db/src/tenant-tables.ts` (`keep`). No code copies a tenant yet (TS6D is not built). `platform.payment_accounts` stays in the platform database, so a move does not touch it. The pay page answers 503 with `Retry-After` (the merge), the four procedures `TENANT_MOVING` (`isolation/hosting.test.ts` runs every procedure), the hook 500 without an alarm (repaired). Jobs are run again by the queue; a job whose last attempt also falls into the move is reported by the runner, as every job is.
- **Export**: the three tenant tables come from the catalog, so they are in the archive. `platform.payment_accounts` is not in the fixed list `PLATFORM_TABLES`, and need not be: each payment row carries its account id, and the account itself is the tenant's own at Stripe. A tenant that connected and never took a payment has no trace of the account in its archive.
- **Deletion**: `platform.payment_accounts` is deleted in `packages/server-admin/src/procedures/delete.ts`, beside `main`'s new `api_key_hours`; tenant tables go through `tenant_fn.purge_tenant`, which reads the catalog. `export-delete.test.ts` covers the account.
- **Restore**: the tenant tables are `keep`; `platform.payment_accounts` is listed in `packages/server-admin/src/restore/outside.ts`.
- **Public API and API keys**: no `payments.*` procedure has `publicApi`, so a key reaches none; `packages/api-contract/test/public.test.ts` names all ten a key may call.
- **Outgoing webhooks**: `packages/server/src/webhooks/events.ts` offers `record.*` only, so no payment topic leaves.
- **SSO, SCIM and the network allow-list**: `connect` and `refund` use the same sign-in time (15 minutes) as `main`'s new procedures, and the allow-list covers all four procedures through the shared request path. The hook and the pay page take no member session and are listed so in `packages/server/test/network/harden.test.ts`.
- **The workspace's audit log**: was missing, repaired (above).
- **Route limiter and jobs**: `/api/pay/*` is in `OPEN_ROUTE_LIMITS`, the hook falls under `/api/hooks/*`; `registerPaymentJobs` and `doorCleanJob` are registered, and K1 counts all jobs as covered.

For the chain session:
- No test was red because of `main`, so no worktree of `origin/main` was made.
- `records:slow`: `main`'s 40 s (TS7AS12, from one run of 22.2 s) is below 1.5 times the 65.9 s and 38.4 s T12GS06 measured. The limit is `main`'s to raise.
- The full verify took 2167 and 1980 s here, against 1,112 to 1,555 s in this track before the merge. The gate of TWS9S10 allows 2,400 s; the suite `verify` allows 1,000 s and cannot pass on this machine.
- `kpi:k1` took 204.5 s of 240 s; the history of `docs/acceptance/suites.json` (all branches) holds failed entries of 23 December stopped at 240 s. `kpi:k1:selftest` was not run; TWS9S08b measured 858 s against its limit of 300 s.
- `origin/main` has moved on since the merge (70fff32fe, pull request 174, sql-isolation slices). It is not in this tree.
- `node tools/checks/report.mjs` names rows missing in `docs/BUILD_REPORT.md` for `kpi:payments` and the four `signin:*` suites, which now have entries. That is TWS9S10b's.
- The KWS20 row in `docs/KPI_LOG.md` carries the step id TWS9S08b, although this step ran it.

Deviations:
- `packages/server/src/procedures/audit.ts` belongs to track T12G. It is changed because the gap shows there, by the brief's "in the files where it shows".
- Five limits go up again within what `main` has, as point 3 of the brief allows.

Skipped: none. No live check belongs to this step. No library was searched for: nothing generic was built.

Plan changes needed: none in the briefs. TWS9S10b can add the audit rule to the threat model's row on the workspace's audit log (track T12G).
