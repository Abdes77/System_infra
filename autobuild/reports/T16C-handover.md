# T16C: hand-over note

State of 30 December 2026, 20:25 UTC. The track **rests until Tuesday 5 January 2027, 21:00 UTC** (the account's weekly usage); chain C calls it then. If another chain goes on with it before that, the board says so.

## Where the track is

- **13 of 27 steps done and gated**; the last ones, T16CS06b, T16CS15 and T16CS01b, on 30 December, 18:13 UTC, after a green full verify (172,837 passed, 92 skipped).
- The run is **paused between two steps**: no step is open. The branch holds `main` 9a262aa7a4 (merges 11 and 12, `T16C-merge-11.md`) with the repaired `autobuild/ab.mjs`.
- The line for `inventory/events.ts` in `NEVER_REACTS` of `tools/checks/assistant-actions.mjs` is on the branch already as a commit of its own, fe6dde933e, as board order 1218 allows. `tools/checks` stays protected in every step.
- **Eight steps are built and wait in `autobuild/wip/`**, one patch each. They apply one after the other to the branch, in this order (tried): `T16CS07a`, `07b`, `08`, `09`, `10`, `11`, `12`, `13` (`-draft.patch`).

| Step | Independent review | Unproven |
| --- | --- | --- |
| T16CS07a | done, and its number pattern test too | the repaired test helper `expectConsistent` is not reviewed |
| T16CS07b, 08, 10, 12, 13 | done | |
| T16CS09 | done, and its later repair too | |
| T16CS11 | **none**: begun and stopped at 20:19, nothing written | everything its report claims |

**None of the eight has a green full verify.** Each patch holds the step's report and, where there is one, its review report.

## The two shared full verifies of 30 December

1. 18:34, without T16CS11: 3 failed, 174,891 passed. `field-options.test.ts` (the stock move's number pattern was not in its list) and the inbox measurements `inbox/kpi.test.ts` and `inbox/meta/kpi.test.ts` (the reorder job ended `skipped` in workspaces without stock). Repaired and reviewed; in the patches of 07a and 09.
2. 19:53, with those repairs: stopped by hand at 20:10 after about a third of the files, red in `inventory/count.test.ts` (four cases over their time). Cause, reproduced with `analyze` before the file: `expectConsistent` looked up the entries of each line one by one, 3 to 16 s while the statistics did not know the tenant. It is one pass now (patch of 07a); old and new query found the same five planted errors. With it and T16CS11 the folder `packages/server/test/inventory` is green in that same state (338 passed).

Readings so far: K1 for T16CS12, quiet machine: 0 leaks, 4,991 cases, 171 of 171 tables, 368 of 368 procedures, 84 of 84 jobs. K2 for T16CS13: 27,108 of 27,108. T16CS11 as its builder reports: T16C-KS1 p95 151.7 ms (target 800), KS2 0 differences after 640 steps, KS3 200 at once, 20 refused, 0 errors; a move of 1,000 lines posts in 3.2 s at most (limit 5 s).

## Next, in this order

1. Fetch and merge the newest `main` in the pause (merge commit; independent review where it touches the track's code; `T16C-merge-11.md` shows how the text conflicts and the test counts were joined). If it brings T15I or T18L: `payments` and `ledgeraccounts` go into the list of `4179_retained_stock_ledger.sql`, under a number above the highest in `main` (orders 1190, 1205), and `kinds-of-retained-archives-test.patch` goes in with it.
2. Review T16CS11 and the helper `expectConsistent`: independent, on the tree with the patches up to 11 applied.
3. Put the eight patches on top as commits and run **one** full verify on the last of them (order 1214), alone on the machine, about 70 minutes, not across midnight UTC; before it rebuild `erp_test`, `erp_moved_platform`, `erp_moved_tenant` and `erp_multi_platform`.
4. When it is green: `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`; put T16CS07a's content and report in place (the report gets `Verify: exit 0` with that commit), `node autobuild/ab.mjs gate --wait 540`; then its review report, the gate again. The same for 07b to 13. Delete each patch with its step. `pause` before the last gate call of T16CS13.
5. After T16CS13, with T15I not in `main`: push, bring this note up to date, `pause`, tell chain C. T16CS16 and what follows need T15I in `main`; T16CS14 needs TBLK2 and TBLK3 (WAITS.md).

The rules for the gap between two steps, shared runs and the machine are in `autobuild/steps/WAITS.md`.

## Findings for others

- `packages/records/src/sql/compile.ts`: a comparison ends in `is true`, so the stock card never uses its index.
- `packages/db/src/write-path.ts` inserts events one statement at a time; over a network a transfer of 1,000 lines could pass 5 s.
- A report export stays downloadable after its owner left the unit.
- For part 17: a reversed move keeps its source in the unique index of 1601, so that source can get no new move; one `lockForPosting` per change; a source is not looked up, so pass only a record that was read.
- `inventory.reorder.sync` is started for every record event of every workspace, as two other jobs are; each run reads the published schema. The cost is not measured.
- `docs/design/part-16.md` still names the old feature and queue of that job.
- `packages/records/test/index-plan.test.ts` (of main): its seeding hook ran past 30 s once at T16CS01b's last gate and passed on the second try. Not looked into.
