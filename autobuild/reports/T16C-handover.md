# T16C: hand-over note

State of 30 December 2026, 18:15 UTC. The work goes on until chain C says that the account's week stands at 95 percent; then rest until Tuesday 5 January 2027, 21:00 UTC.

## Where the track is

- **13 of 27 steps done and gated.** T16CS06b, T16CS15 and T16CS01b were closed at 18:13. The run is **paused between two steps**: no step is open, so `main` can be merged.
- The branch holds `main` 4695771d6c (merge 11, `T16C-merge-11.md`). Newest facts are in this note; `autobuild/steps/WAITS.md` is corrected to the same state.
- Built and independently reviewed, no green full verify yet, as patches in `autobuild/wip/`, to be applied in this order on the branch:
  1. `T16CS07a-`, `T16CS07b-`, `T16CS08-`, `T16CS09-`, `T16CS10-`, `T16CS12-draft.patch` (the name says draft, each holds its review report and corrections)
  2. `T16CS13-draft.patch` (built and reviewed, K2 100 percent)
  The place of `T16CS11-draft.patch` is between 10 and 12.
- `kinds-of-retained-archives-test.patch`: one more case for `packages/server-admin/test/lifecycle/stock-ledger.test.ts` (passes, not reviewed); goes in with the next merge of `main`.

## Full verify of T16CS06b, 15 and 01b (content cb646f1eda, on main 0a1f28e748)

| Run | End | Red |
| --- | --- | --- |
| 13:54 | exit 1 | `tools/db/global-setup.test.ts`: two old local test databases, rebuilt since |
| 15:03 | exit 1 | `packages/market/test/hostile.test.ts` and `packages/posts/test/text.test.ts` (both of main, both measure time) |
| 16:45 | **exit 0**, 3,807 s | nothing: 172,837 passed, 92 skipped |

Both timing tests are repaired in main since pull request 326.
K1 for T16CS12, quiet machine, 16:39: 0 leaks, 4,991 cases, 0 failed, 171 of 171 tables, 368 of 368 procedures, 84 of 84 jobs.

T16CS01b's last gate: `pnpm test packages/records` failed once and passed when run again by the gate: `packages/records/test/index-plan.test.ts` (of main), its seeding hook ran past its 30 s. The full verify and the build gate were green there. Not looked into further.

## Rules learned (also in WAITS.md)

- Nothing at all runs beside a full verify. It takes 66 minutes and must not cross midnight UTC. Before it, drop and rebuild `erp_test`, `erp_moved_platform`, `erp_moved_tenant` and `erp_multi_platform` (`pnpm db:setup`, `pnpm db:migrate --target test`).
- `main` is merged **only between two steps** (order 1199): run `pause "<reason>"` before the last gate call of a step, merge, `replan` if the plan changed, commit, `resume`, `next`. No `takeover`.
- `next` deletes the step's report: put the report in place after `next`.
- Steps that own different files may share one full verify; 07a, 07b, 08, 09 and 10 need one each; 11, 12 and 13 may share one.
- `4179_retained_stock_ledger.sql` must hold every kind of main's list of that moment (`ledgeraccounts`, `payments`) plus `stockledger`, under the highest number in main (order 1190).
- No test leans on the order of `ConflictError` and `document_posted` (order 1175).

## Shared full verify of 07a, 07b, 08, 09, 10, 12 and 13 (one stack, order 1214)

- 18:34, stack on main 9a262aa7a4 (merge 12): red. `field-options.test.ts` (the stock move's number pattern was not in its list) and the two inbox measurements `inbox/kpi.test.ts`, `inbox/meta/kpi.test.ts` (the reorder job ended `skipped` where there is no stock). 3 failed, 174,891 passed; nothing else. Both repairs are independently reviewed and folded into the patches of T16CS07a and T16CS09.
- 19:53, the stack with the repairs: stopped at 20:10, red in `packages/server/test/inventory/count.test.ts` (four cases over their time). Cause, reproduced with `analyze` before the file: the test helper `expectConsistent` looked up the entries of each line one by one, which takes seconds while the statistics do not know the tenant. Rewritten as one pass (in the patch of T16CS07a).
- T16CS11 is built (`T16CS11-draft.patch`, its place is between 10 and 12); its review and that of the helper run since 20:20. Then one full verify of the eight steps.
- The line of `tools/checks/assistant-actions.mjs` that T16CS07a needs is a commit of its own before the step (board order 1218); `tools/checks` stays protected.

## Next

Steps 1 and 2 are done (merge 11; the kinds test waits for the merge that brings T15I). The full verify of T16CS07a's content is next.

1. `git fetch origin main && git merge origin/main` in the pause (no step is open), as a real merge commit; keep our own `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}`; the list for taking main is in the assignment rules of `autobuild/CHAIN_C.md` and in WAITS.md. Independent review where it touches the track's code.
2. Add the lines of T16CS07a, 07b, 08, 09 and 12 to `autobuild/FABLE_OWED.md` (their reviews ran on the second model at high effort), apply `kinds-of-retained-archives-test.patch`, commit.
3. Restack the patches on the merge; one full verify of T16CS07a's content, alone on the machine.
4. `node autobuild/ab.mjs resume`, `next`, put the content and the report in place, `gate --wait 540`; delete each patch when its step is built. Then 07b, 08, 09, 10 the same way, and 11, 12 and 13 with one shared run.
5. After T16CS13, with T15I not in main: push, hand-over, `pause`, tell chain C.
