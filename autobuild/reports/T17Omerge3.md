# T17O merge 3: track T15I (invoices, not yet in main) into claude/final-build-t17o

Source: commit 37ba2e2da2 of `claude/final-build-t15i-f-a` (it holds main 287ac68c8). Merge commit: d30908301b (parents 87d074e9f8 and 37ba2e2da2). Ordered by the chain session. Nothing was pushed, and no file of T15I was changed.

## Conflicts (17 files; T15I's and main's entries first, ours last)

| File | Resolution |
| --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` | ours, as before the merge; `HANDOVER_T17O.md` and `autobuild/steps` are unchanged too |
| `autobuild/kpi.json` | T15I's |
| `autobuild/FINDINGS.md`, `docs/KPI_LOG.md` | both sides |
| `docs/DECISIONS.md` | both sides; "Final build, track T17O" is the last heading, with two new lines (the contract's merge record and this merge) |
| `docs/contracts/tenancy.md` 1.4 | one sentence with the exceptions of both: four purchasing tables, `invoicing_payments` |
| `tools/contract-frozen.json` | written by `pnpm contract:record` while the merge was open |
| `packages/api-contract/test/contract.test.ts` | T15I's title, `purchasing.orders` last; the lists merged by themselves |
| `packages/db/src/schema/tenant.ts`, `tenant-tables.ts`, `test/tenant-rows.ts` | both sides |
| `packages/db/test/tenant-tables.test.ts` | counts added up: 66 restore, 69 keep, two counters, nine transient, twelve guard; guard list with all five new tables |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | both keys left out of the plan's features |

T15I's run-only files were taken out again (steps, `side`, `handoff/T15I`, reports). Eight of its review reports stay, because contract record lines name them: T15IS02b, T15IS06, T15IS08, T15IS10, T15Imerge2a, 2b, 4 and 6. Files main brought (TUI02, TUI05, TUI09 reports, specs, archive) stay. The build tooling equals main's. `tools/test/count-baseline.json` differed on our side only and is unchanged.

## Repairs

None were needed: no test or check was red. Looked at for silent conflicts: feature key lists, the registry of typed tables, restore and export lists, client role extras, the trigger and registry tests, `not-compared.test.ts`, the isolation parts, and every changed file that loops over these lists.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `pnpm contract:record` | 0 | one merge line (`tenancy.md`) |
| `erp_dev`, `erp_test`, `erp_multi_*`, `erp_moved_*` made anew; `pnpm db:setup`, `db:migrate`, `db:migrate --target test` | 0 | |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | side by side; typecheck 57 of 57 |
| `npx vitest run packages/db/test` | 0 | 213 files, 5,450 passed |
| the same on `packages/records/test/documents`, `packages/server/test/purchasing`, `packages/server/test/isolation/part-17.test.ts`, `packages/api-contract/test` | 0 | 26 files, 663 passed |
| the same on `packages/server/test/invoicing` | 0 | 16 files, 450 passed, 1 skipped (`post-latency.test.ts`: runs only with `ERP_KINV=1`) |
| the same on `packages/config` | 0 | 80 files, 1,906 passed |
| the same on the neighbours below | 0 | 110 files, 9,665 passed |
| `node tools/checks/frozen.mjs --reviewed` on the merge commit | not 0 | 9 lines, see "Not verified" |

Neighbours (not ordered, run to find silent conflicts): server-admin `lifecycle/{documents,export}`, `restore/{guard-prints,record-version,swap}` and `invoicing-upgrade`; server `isolation/{not-compared,part-15-documents,part-15-invoicing,registry-worker,tables}`, `assistant/{card,grounds,reactions}`, `billing`, `billing-stage`, `finance`, `crm-template`, `crm-invoice-reach`; permissions `contract` and both part 15 matrices; records `owner`; `packages/purchasing`, `packages/stock`, `tools/seed`.

## Findings about T15I

1. **Merge 10 of T15I (37ba2e2da2) removes 52 files of other tracks that main has:** 50 in `autobuild/steps` (TUI02, TUI09, `tui02-checks.mjs`, `tui09-checks.mjs`) and 2 in `autobuild/failed` (`TUI02S04a.patch`, `TUI09S06.patch`). Proof: `git diff --name-only --diff-filter=D 287ac68c80 37ba2e2da2`. When T15I goes into main, it deletes them there. **The same now holds for this branch**: `autobuild/steps` had to stay as it was, and main 287ac68c8 is now an ancestor. Both tracks must bring them back from main before their pull request: `git checkout origin/main -- <those paths>`.

No fault was found in T15I's code; it was not reviewed, only run.

## Not verified

- No full `pnpm verify`, no browser suite and no KPI was run. No independent review of this merge was done.
- `frozen.mjs --reviewed` still names 9 lines, none of them from this merge. Seven are old merge lines of main (`docs/DECISIONS.md` 3815 to 3819, 3845, 3870) whose merges it cannot find in git; this clone is shallow, which is the likely cause, not proven. Two are the review reports of T17OS02 and T17OS03, which wait in `autobuild/reviews-pending`.
- `tools/test/count-baseline.json` does not hold T15I's test files, and still has the old title of the count test in `tenant-tables.test.ts`. The plan writes it anew in T17OS21.
