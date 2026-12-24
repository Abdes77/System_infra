# T16C · Merges of main and of T15D (24 December 2026)

Two merge commits, no rebase, no squash, not pushed.

| Merge | Commit | First parent | Second parent |
| --- | --- | --- | --- |
| 1, `origin/main` | ff6c743001fb6f63358814833c653e3e88f095da | 2a2d0dd40f3f7e0c2f919fae89fd7c79ee5731f3 | 3dc41420047c76696ffa2e13d1d5e3040b961766 |
| 2, `origin/claude/final-build-t15d` | 2c6b79db81816ee700e7ba48d2f8300c2e61e2e2 | ff6c743001fb6f63358814833c653e3e88f095da | f3955daceed973be51d864fbe17ede26c2069049 |

This report and the repairs are the commit after them, "T16C: repairs after the merges".

## Conflict files

Order in every list: main, then T14N and T15D, then T16C. After each merge a script compared the added lines of
both sides with the tree: only lines that were combined or recounted differ, and the T15D readings left out on purpose.

**Merge 1**

- `.dependency-cruiser.cjs`: `T('site')` and `T('stock')` for the server; `T('stock')` for the blocks merged by itself. The loop of one rule per folder reads both.
- `docs/ARCHITECTURE.md`: main's procedure rows, the two `inventory` rows after `money`.
- `docs/DECISIONS.md`: both sides, T16C's section last.
- `docs/contracts/tenancy.md` §1.4: main's text (audit logs `SELECT, INSERT`, `country_pack_entities`, `hosting`) with our three tables.
- `packages/api-contract/test/contract.test.ts`, `packages/config/src/features.ts`: `inventory.core` after main's eleven keys.
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/client-role.extras.json`: union.
- `packages/db/test/tenant-tables.test.ts`: 59 restore (main's 56 and three stock tables), four guard (main's three and the ledger), 59 keep.
- `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`, `packages/server/test/billing-stage/matrix.test.ts`: union of the keys and procedures.
- `packages/server/test/isolation-inputs/types.ts`: union of the ids.
- `packages/server/test/isolation/world.ts`: main's one-statement `refresh`; our `warehouseVersion` is one more column of it instead of a statement of its own.
- `tools/contract-frozen.json`: main's here, recorded again in merge 2.
- `autobuild/CHAIN_C.md` (no conflict): main's version.

**Merge 2**

- `autobuild/PLAN_REVIEW.md`, `SPEC.md`, `plan.json`, `state.json`: ours. T15D's `steps/T15DS*.md` and `steps/t15d-checks.mjs` were left out; its reports and the archive of T14N came in; `autobuild/specs/T14N/SPEC.md` went, as T14N closed.
- `autobuild/kpi.json`, `docs/acceptance/suites.json`: ours (main's). T15D and T14N add no suite and no KPI of their own.
- `autobuild/FABLE_OWED.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`: both sides.
- `docs/contracts/tenancy.md` §1.4: `period_locks`, the three invoice tables and `document_renders` added before our three tables.
- `packages/api-contract/src/schemas/index.ts`, `packages/server/src/procedures/index.ts`: union.
- `packages/api-contract/test/contract.test.ts`, `packages/config/src/features.ts`: `money.numbering`, then `finance.periods` before `inventory.core`.
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/client-role.extras.json`: union.
- `packages/db/test/tenant-tables.test.ts`: 59 restore, 60 keep (`period_locks`), eight guard (four of documents).
- `packages/server-admin/test/restore/swap.test.ts`: main's tenant `s` and T15D's tenant `v` both.
- `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`, `packages/server/test/billing-stage/matrix.test.ts`: union.
- `tools/contract-frozen.json`: `pnpm contract:record`.

## Record lines in docs/DECISIONS.md

- Merge lines: `docs/contracts/tenancy.md` for merge 1 and for merge 2, `docs/contracts/records.md` for merge 2.
- Two older merge lines were made change records, as T14F, T12D, TS6A and TINB2 did before: T14N's of `docs/contracts/records.md` (bf6a1db8…) and T15D's of `docs/contracts/tenancy.md` (f2178b62…). Each named a hash of main that a merge line of main names too, and a hash can be a merge parent once. The hashes are unchanged. T15D meets the same two when it merges main.

## Semantic repairs

1. `packages/records/test/documents/triggers.test.ts` (**a test of T15D changed; please judge it**): it wants every `rt_` table in the registry of typed tables, and our `rt_stock_entry`, `rt_stock_balance` and `rt_stock_reorder` are entered by T16CS02b. They are now named in `NOT_YET_REGISTERED`, the comparison stays exact, and a new case holds that a type on one of them is `invalid_storage`. Why not entered now: the registry has no `history` and `keys` yet (T16CS01), and see "Briefs".
2. Looked at, no change needed: the audit masking (`inventory.warehouse.save` shows only what every member reads); K1's self-test (part-16 stays green with `membership`, `handoff` and `workspace-host` planted); `legalEntity`, `calendarBusy`, floating promises, limits, connection uses (the code of T16C has no such list or call; typecheck, lint and the suites pass).

## Commands

Test database: `erp_test` dropped, `pnpm db:setup` exit 0, `pnpm db:migrate` exit 0 (193 files; it migrates `erp_dev`, the
test run migrated `erp_test` itself). One vitest at a time.

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck` | 0 | |
| `node tools/verify.mjs --only lint` | 0 | |
| `node tools/verify.mjs --only check` | 0 | 38 checks, 200 fixtures |
| `node tools/checks/frozen.mjs` | 0 | 53 files |
| `node tools/checks/frozen.mjs --reviewed` | 1 | only the review file below is missing (two lines name it) |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 exceptions |
| `pnpm test packages/server/` | 0 | 780 files; 14,238 passed, 0 failed, 43 skipped (live and `ERP_*` measurement tests) |
| `pnpm test` over the seven groups below | 1 | 24,848 passed, 1 failed (repair 1), 12 skipped |
| `pnpm test packages/records/test/documents/triggers.test.ts` after the repair | 0 | 7 passed |
| `pnpm test` over all other packages, apps and tools, with the whole of packages/records again | 0 | 47,824 passed, 0 failed, 11 skipped |

The groups: packages/db 3,817 passed; packages/records 3,438 passed, 1 failed, then 3,442 passed, 0 failed after the repair;
packages/permissions 14,169; packages/config 1,501; packages/api-contract 102 (and api-contract-admin 23);
packages/server-admin 1,378; tools/checks 420. No time-limit failure.

Typecheck, lint, check and `frozen` ran again after the repair: exit 0. Not run: the browser suites, `pnpm kpi:k1`, K2 to K7.

## Review file still wanted

`autobuild/reports/T16Cmerge.review.md`. The check takes letters and digits only in that name, and the report must hold both
full paths: `docs/contracts/records.md` and `docs/contracts/tenancy.md`.

## Briefs in autobuild/steps/ (what was seen in passing)

- **T15D's system writes are not in this tree.** `store/documents.ts` (`SystemCtx`, `lockDocument`, `readChildren`, `writeSystemColumns`, `insertSystemRows`) is T15DS08 and `takePostingNumber` is T15DS09, both not built. T16CS01, T16CS07a, T16CS07b, T16CS08, T16CS09 and T16CS10 still wait. The briefs name T15DS05 and T15DS06 for them.
- The registry is T15DS04 (briefs: T15DS03), the store's refusals T15DS06 (briefs: T15DS04), `assertPeriodOpen` T15DS03 (briefs: T15DS07); these three are here. There is no `period_open`: the functions are `tenant_fn.period_guard` and the table `tenant.period_locks`.
- By T15D's brief `insertSystemRows` emits no event; the caller's change must emit `record.created` and the like. T16CS01 says the function emits it.
- **T16CS02b cannot enter the ledger and the balance without a change to T15D's test or a migration 1604.** `triggers.test.ts` holds that no column is `not null` without a default, that every default is an option of a field, and that a table with system columns has a guard trigger. `rt_stock_entry` and `rt_stock_balance` have required columns and, by design D12, no trigger.
- `TypedTableDef` has no `history` and no `keys`; T16CS01 adds them, as planned.
- New audit rows about moves, lines or entries under an object kind of their own need a case in `aboutOf` of `packages/server/src/procedures/audit.ts` (T16CS07a, T16CS07b, T16CS08, T16CS10).
- The swap of a tenant restore now compares every `guard` table, so a stock entry posted after the restore point, or while the swap runs, refuses the restore (`changed_since:rt_stock_entry`).
