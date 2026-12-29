STATUS: DONE

Verify: exit 0 in 1793 s

Merge of `origin/main` (b72034c57) into `claude/final-build-t12g` (d212aa2e7). The merge is not committed; every resolved file is staged. 1793 s is over the 1,000 s gate limit and also over the 1,100 to 1,600 s expected here. The run held 1,478 test files (55,696 tests passed, 48 skipped).

## For the reviewer: what was more than putting two sides together

1. `packages/server/src/middleware/rpc.ts`: `authorizeProcedure` was built again from main's `rpcStage`.
2. `packages/server-admin/src/config/upgrade.ts`, `fleet/rollouts/control.ts`, `procedures/rollouts.ts`: main's new `rollouts.rollback` opened tenant databases in a staff request without a log row. It now goes through `staffTenantDb`.
3. `packages/server-admin/test/tenant-access/logged.test.ts`: two new exempt entries (rollout tick) and one entry with a new expression.

## Conflicted files (20)

| File | How it was resolved |
| --- | --- |
| `autobuild/kpi.json` | main's file; this track has no key main lacks. `kpi:k1` then wrote its new reading (2527 cases, 226 procedures) |
| `docs/ARCHITECTURE.md` | main's table rows (`money`, `signin`), then the `audit` row |
| `docs/DECISIONS.md` | main's lines, then the track's, then the lines of this merge |
| `docs/KPI_LOG.md` | main's lines, then the track's |
| `docs/THREAT_MODEL.md` | main's section on portal domains, then the T12G section, to which one bullet on rollouts was added. The row "Staff script sandbox (track T19A)" is main's, letter for letter |
| `docs/contracts/tenancy.md` | §1.4 and §1.5: main's exception for `tenant.legal_entities` and this track's `SELECT, INSERT` on the audit tables; §3: main's `signin_handoff_*` rows, then `handoff_staff_allowed` |
| `tools/contract-frozen.json` | rebuilt by `pnpm contract:record` |
| `packages/config/src/features.ts` | main's keys in main's order, then `audit.log` |
| `packages/api-contract/test/contract.test.ts` | main's key list and title, then `audit.log` |
| `packages/db/src/contract.ts`, `packages/db/src/platform-api.ts` | `handoff_staff_allowed` (still takes the shared lock) beside main's `signin_*` functions |
| `packages/db/test/client-role.extras.json` | `SELECT, INSERT on tenant.audit_log_v2`; main had moved the `print_outputs` line, it stands once |
| `packages/server/src/auth/index.ts` | exports of both sides |
| `packages/server/src/routes/handoff.ts` | imports of both sides; the body merged by itself: the support redeem still asks twice and deletes the session on a late no |
| `packages/server/src/middleware/rpc.ts` | see "What main added" |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | main's lists of keys no test plan holds, then `audit.log` |
| `packages/server/test/billing-stage/matrix.test.ts` | main's reads and spends, plus `audit.list`; no name of either side is missing (compared by script) |
| `packages/server-admin/src/config/upgrade.ts` | main's shared `planTenantUpgrade` and `rollbackUpgrade`, each with the track's opener `open`; one database for the reads and the write |
| `packages/server-admin/src/procedures/upgrades.ts` | main's shared functions, called with `staffTenantDb` on the process role |

Changed without a conflict: `packages/server/src/routes/audit-export.ts`, `packages/server-admin/src/fleet/rollouts/control.ts`, `packages/server-admin/src/procedures/rollouts.ts`, `packages/server-admin/test/tenant-access/logged.test.ts`, `packages/server/test/auth/signin-handoff.test.ts`, `packages/server/test/auth/signin-switch-off.test.ts`. New: `packages/server/test/procedures/audit-export-limits.test.ts`.

## What main added that this track's rules now cover

- **Request checks.** The switched-off sign-in methods, the front door's outcome, the request buckets of tenant and person, the cap on database work, the quota, `429 TENANT_BUSY` and the data of `SIGNIN_REQUIRED` are in `authorizeProcedure`, in main's order. `rpcStage` and `GET /api/audit/export` both call it. The end of a request (`over.db.concurrent`, `RateLimit-*` headers) is `endOfTenantRequest`, also called by both.
- **The export under these limits.** New tests: 429 with an empty bucket, 401 for a switched-off session before any charge, `TENANT_BUSY` before the first byte, and a download that breaks off when a later page is refused. The three limit cases fail when the export's two new lines are taken out; the 401 case does not depend on them.
- **`rollouts.rollback`.** Each tenant's log gets its `staff_access.upgrade` row before its versions are read. Without the row that tenant is refused with `ERROR`, unread.
- **Rollout tick, exempt by file and exact expression.** `planCandidate` (`fleet/rollouts/plan.ts`) and `upgradeWrittenOf` (`fleet/rollouts/waves.ts`) run in the worker or the cron route, with no staff request, and read published versions and pins. A new case fails if a staff procedure names a unit of the tick, or if the list of procedure files that call a function with a default opener changes, or if one of them stops using `staffTenantDb`.
- **Other new staff procedures** (plans, trials, billing policies, limits, change sets, `templates.aiPropose`, `signin.authenticatorRemove`): the guard finds no tenant opener in them.
- **Audit masking.** I read main's new audit writers (imports, money, sign-in policy, portal domains, billing): ids, counts and workspace settings, no record values. No new masking was needed.

## Frozen files changed

Two merged files, each with its merge record line in `docs/DECISIONS.md`:

- `docs/contracts/tenancy.md`: 4a6d3d75992336c2ba584c73e61604dc4b3c66ebee4938cf58aac5ad24a7785c
- `packages/db/test/contract/client-role.allow.json`: 993a8fe25e6cb4517cf9c4aa5f92318e740f0a5ccbe1618a3ee5236a8d159842

`packages/db/test/contract/client-role.test.ts` and `packages/db/test/contract/write-path.test.ts` are this track's versions, `packages/db/test/contract/platform-api.test.ts` is main's; each has its record already. Review file: `autobuild/reports/T12GmergeMain.review.md`, written by another agent.

## Commands

| Command | Exit |
| --- | --- |
| `pnpm install` | 0 |
| `pnpm db:setup` | 0 |
| `pnpm db:migrate`; `--target test`; `--target split` | 0; 0; 0 |
| `node tools/checks/findings.mjs --report --write` | 0 |
| `pnpm contract:record` | 0 |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 1 while the manifest still held conflict markers and one test was unformatted, then 0 |
| `node tools/verify.mjs --only check` | 0 |
| `node tools/checks/frozen.mjs`; `node tools/checks/findings.mjs --schema` | 0; 0 |
| `pnpm test:contract` (it runs every test file) | failed: 1 of 55,744 tests, see below. Not run in full again |
| `pnpm test:contract` on the contract folders, `packages/server/test/auth`, `test/support` and the audit tests | 0 (55 files, 2,022 tests) |
| `pnpm kpi:k1 --gate` | 0: 0 leaks in 2527 cases, 226 of 226 procedures |
| `pnpm kpi:k2 --gate` | 0: 13003 of 13003 |
| `pnpm verify` | 0 in 1793 s |

The one failure was in main's `signin-handoff.test.ts`: it wrote a support hand-off for a staff id that names nobody, which this track refuses. It and `signin-switch-off.test.ts`, which did the same, now use `supportStaffMember()`; no assertion changed. No test had to be run again for flakiness.

## Not done, or open

- The front door's places stay for `/api/rpc/*` only, as main set them, so exports do not take one. They are held by the request buckets and `db.concurrent`.
- `node tools/checks/frozen.mjs --reviewed` was not run: it needs the review file and the merge commit.
- `pnpm kpi:k4 --gate`, `pnpm test:e2e` and `pnpm test:a11y` were not run after the merge; they were not asked for. The K4 reading in `autobuild/kpi.json` is main's.
