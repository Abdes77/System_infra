# T16C: hand-over note

State of 30 December 2026, 17:25 UTC. Rest until Tuesday 5 January 2027, 21:00 UTC, from 19:00 UTC on 30 December at the latest.

## Where the track is

- 10 of 27 steps done and gated. Open: **T16CS06b** (issued, attempt 1, phase build; nothing of it in the main tree yet).
- The branch holds `main` 0a1f28e748 (merge 10). Newest facts are in this note; `autobuild/steps/WAITS.md` is behind and is corrected between two steps.
- Built and independently reviewed, no green full verify yet, as patches in `autobuild/wip/`, to be applied in this order on the branch:
  1. `T16CS06b-15-01b-reviewed.patch` (three steps, one shared full verify)
  2. `T16CS07a-`, `T16CS07b-`, `T16CS08-`, `T16CS09-`, `T16CS10-`, `T16CS12-draft.patch` (the name says draft, each holds its review report and corrections)
  3. `T16CS13-draft.patch` (built, K2 100 percent; its review runs: `T16CS13-review-wip.patch` when it is there)
  4. `T16CS11-draft.patch`, when it is there: unfinished, read its report first
- `kinds-of-retained-archives-test.patch`: one more case for `packages/server-admin/test/lifecycle/stock-ledger.test.ts` (passes, not reviewed); goes in with the next merge of `main`.

## Full verify of T16CS06b, 15 and 01b (content cb646f1eda, on main 0a1f28e748)

| Run | End | Red |
| --- | --- | --- |
| 13:54 | exit 1 | `tools/db/global-setup.test.ts`: two old local test databases, rebuilt since |
| 15:03 | exit 1 | `packages/market/test/hostile.test.ts` and `packages/posts/test/text.test.ts` (both of main, both measure time) |
| 16:45 | running | see the table's next version |

The repair of `hostile.test.ts` is in main (58afd2692b); that of `text.test.ts` comes with pull request 326. A red run never counts as green.
K1 for T16CS12, quiet machine, 16:39: 0 leaks, 4,991 cases, 0 failed, 171 of 171 tables, 368 of 368 procedures, 84 of 84 jobs.

## Rules learned, not in WAITS.md yet

- Nothing at all runs beside a full verify. It takes 66 minutes and must not cross midnight UTC. Before it, drop and rebuild `erp_test`, `erp_moved_platform`, `erp_moved_tenant` and `erp_multi_platform` (`pnpm db:setup`, `pnpm db:migrate --target test`).
- `main` is merged **only between two steps** (order 1199): run `pause "<reason>"` before the last gate call of a step, merge, `replan` if the plan changed, commit, `resume`, `next`. No `takeover`.
- `next` deletes the step's report: put the report in place after `next`.
- Steps that own different files may share one full verify; 07a, 07b, 08, 09 and 10 need one each; 11, 12 and 13 may share one.
- `4179_retained_stock_ledger.sql` must hold every kind of main's list of that moment (`ledgeraccounts`, `payments`) plus `stockledger`, under the highest number in main (order 1190).
- No test leans on the order of `ConflictError` and `document_posted` (order 1175).

## Next command

If the last run above ended with exit 0: apply T16CS06b's part of the first patch, write `Verify: exit 0` with the commit into its report, `node autobuild/ab.mjs gate --wait 540`; then T16CS15 and T16CS01b the same way.
If it was red: repair by cause. The open step holds nothing, so the newest `main` has to wait until it is closed, or until chain A's repaired `ab.mjs` is named; then run the full verify again.
