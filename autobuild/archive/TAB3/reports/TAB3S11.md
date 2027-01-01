STATUS: DONE

`node tools/kpi/experiments.mjs --only KTB7 --gate` plays 1,000 random histories of one test each on the real code and database, with stored figures, two processes at once and killed processes, and judges the eight rules after every step. It found one fault of the product, a race of two ticks in both homes, which is repaired. The last three runs on the repaired code broke no rule.

Verify: exit 0 in 3475 s

Repaired: rule 7, seed 117597962, history 880 (finding KTB7-117597962-880, step 40, two runs of a tenant's job at once, "a tick failed: job: no_apply").
- What was wrong: the watch reads the row of a test and then the record of its apply, in two statements. When another process took the winner back in between, the look had a watched test without an apply and threw (`no_apply` with a wanted return, else a `TypeError` of `nextMove`). No row was wrong, but the loser of the two failed instead of changing nothing, and a tenant's job was reported as failed and tried again.
- Shortest history: a winner in use, its return wanted (or a stop by staff), and two ticks at the same moment.
- Files: packages/server/src/experiments/tenant-watch.ts (`stored` reads the row again when it is watched without an apply) and packages/server-admin/src/experiments/watch.ts (`lookAt`; the platform had the same gap, seen by reading, not by a history). One that still has its `rev` really lacks the record and is `no_apply` as before.
- Cases: "… between the row of the test and the one of its apply: the look is lost" (the return, a stop by staff) in packages/server/test/experiments/tenant-watch.test.ts and packages/server-admin/test/experiments/watch.test.ts. All four fail without the repair and pass with it. "a watched winner without its record is said, whoever looks" holds the old answer in both.

Found: KTB7-117597962-880 (closed: held 20 times on the repaired code). The race needs a moment of the machine, so 20 good plays prove little by themselves; the four cases above are the proof.

KTB1: 0 of 1,000,000 units changed, 0 of 1,000 splits fail, seed 828780724, exit 0
KTB2: 0 lost, 0 doubled, 0 changed in 1,000 histories, kills in 299, seed 828780724, both in 188.0 s, exit 0
KTB2-results: 0 twice, 0 lost, 0 wrong in 1,000 histories, kills in 300, seed 483716760, 452.1 s, exit 0
KTB7: 0 broken in 1,000 histories, 300 kills landed, 384.4 s, seed 2111174519, exit 0 (the two runs before it: 0 broken, 297 kills, 397.0 s, seed 893669333; 0 broken, 299 kills)
Figures: 703 histories with stored totals, 131 with units the engine measured, 71 with a given verdict; 767 of 6,190 moves were made for the figures
Faults: 12 of 12 found, seed 1169015683, 72.2 s, exit 0
- 1 rev-ignored: rule 6, history 0
- 2 kind-staff-first: rule 4, history 3
- 3 share-limit: rule 1, history 0
- 4 mode-applies: rule 4, history 0
- 5 touch-drops-nothing: rule 2, history 0
- 6 list-before-check: rule 2, history 0
- 7 confirmed-anyway: rule 2, history 4
- 8 two-transactions: rule 8, history 2
- 9 undo-overwrites: rule 8, history 0
- 10 paused-draws: rule 3, history 0
- 11 old-list-used: rule 2, history 0
- 12 feature-kept: rule 2, history 0

## Done when

- `node autobuild/steps/tab3-checks.mjs needs TAB3S11`: "TAB3S11 has what it needs", exit 0.
- KTB1 and KTB2 through the real gate, first thing and again on the final harness: exit 0 both times. No repair of their kinds or drafts was needed.
- KTB7 `--gate`, KTB7 `--fault all`, KTB2 `--part results --fault two-transactions` (found in 4 histories, 14.5 s): exit 0 each.
- A run is repeated by `KTB_SEED`: `KTB_SEED=1592183543 … --fault kind-staff-first --history 6` finds rule 4 again, `--history 0` finds nothing, as in the whole run.
- A planted broken history: two runs on the same code ended at once with exit 1 and its name. With the mistake put into moves.ts the run played it first and ended with exit 1, "still broken". With moves.ts put back it was closed after 20 good plays.
- `erp_experiments_kpi` is gone and no child is left after a normal run, after SIGINT (twice, exit 1) and after the deadline (`KTB_DEADLINE_S=40 … --fault all`: exit 1, the eight faults not found yet are named).
- tools/kpi/test/experiments-guard.test.ts: all pass, together with experiments.test.ts 273 tests before the last change of the harness; the full verify ran both files on the final code.
- `node tools/checks/kpi-log.mjs KTB7`: "row for KTB7", exit 0.
- typecheck, lint and check: exit 0 each; full verify above (2,467 files, 99,463 tests, among them all stories of both homes, packages/db and both `experiments` folders).

Flaky: packages/server/test/billing/revenue-webhook.test.ts, "Stripe that answers after 6 seconds, or slowly each time, holds an event for 5": failed once in the first full verify, passed alone and in the second. That first verify also failed only-writer.test.ts, rightly: the new child wrote a family's mode with its own SQL. It uses `setMode` now.

Rule 14: nothing generic was searched. Used: `seeded` of packages/ads-signals, `swapFns` and `thingsTable` of apply-kinds.ts, the esbuild that is a root dependency already.

Deviations:
- Speed: 384 to 397 s on 4 processors, not one to two minutes. The numbers were kept, as the brief says; the deadline of 600 s leaves about a third.
- The children of a normal run load one file that esbuild makes of the child and its sources (DECISIONS): a start takes 0.9 s instead of 2.7. Children with a fault load the sources through `tsx` behind the loader hook.
- A fourth file in tools/kpi/experiments/, guard-run.mjs, holds the play, the findings and the reading; child-tools.mjs holds `writeLine` and `refuseOtherDatabases`, moved from experiments-child.ts and experiments.mjs, which export them as before.
- Fault 9 changes the stand-in kind's `undo` (apply-kinds.ts), because that comparison is the kind's work and not the engine's. Faults 7 and 8 change the platform's home alone.
- A finding also holds the plan of its history, so that a later change of the random choices cannot replace it.

Settled details:
- A platform tick of a history leaves out `purge-units`: it has no seam and would delete units of the histories beside it. `closing`, `upkeep` and `mend-index` run for the history's tenant once it lost the feature, not in every tick.
- The clock of a history begins one minute after now. What the database stamps by itself stays behind it: the platform's intake never ends in a history, and refusals of `most` limits move a test only on its first day. In a tenant the end of intake is judged.
- On the platform nobody can save a list that stops what is in use (`in_use_breaks`). There the old version is sold below its price from then on and the list stops that act.
- A non-fresh answer may combine a test, a list and a switch that were each read at another moment of the last 10 seconds, because each is kept by itself.
- Beside the eight rules in words the judge counts as broken: a refusal that is not counted, a tick that reports an unplanned failure, a call without an answer after 20 s, and an error the product does not name.
- The harness's snapshot names both schemas in one statement, as the owner of its own database; no product code does.
- No transaction was added, so the table of locks stays as it is.
- KTB 7 is not written to docs/acceptance/experiments.json.

What the numbers do not say:
- While the harness was built, histories broke in runs that recorded nothing and wrote no finding. I looked into each. They were mistakes of the harness: kept reads combined only within one step, a visitor claimed by two persons, totals not in proportion to the shares, the mode of a wrong family, and 100 connections used up, which looked like hangs. None was repaired in the product.
- I took one null reading of KTB 7 out of docs/KPI_LOG.md and kpi.json twice (an unfinished harness; the planted broken history) and deleted the planted finding. The reading with 1 broken history stands in the log.
- `KTB_SEED` repeats the choices, not the moments: a fault that needs a kill or a race, like fault 8, may show in another history.
- The twelve faults are played in histories that contain their situation. Seven other mistakes, planted for a trial without such help and not kept (a move that ignores its `rev`, a stop that takes nothing back, an apply with an incomplete list, a worse winner that stays, a lost stage, 4 days instead of 14, leads that differ), were all found within 241 histories.
- Not played: pages (`tenantArmsFor`), two tests at once about one subject, a kind that follows another one's mode.

For later steps:
- TAB3S12: `Child` takes `{ first, loader, file, name }` and `Pool` takes `(size, { warm, make, isStack })`. The server takes 100 connections: `isStack` and the call `rest` keep idle children from holding them.
- TAB3S14a, S14b: the repair above; `GuardJudge` in tools/kpi/experiments/guard-judge.mjs, whose head says what it adds to the words of 5.7; `SLOW_MS` there lets an answer pass that waited 1 s in vain (0 of 29,300 in the last run).
- Whoever changes a line that a fault edits hears it from experiments-guard.test.ts ("changes a text that stands in the source once").
- `lookAt` of the platform's watch is an async function now and reads one row more, only for a watched test without an apply.

Skipped: nothing.
