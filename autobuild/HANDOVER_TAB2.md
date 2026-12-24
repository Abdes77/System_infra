# Hand-over of track TAB2 (24 December 2026, 08:00 UTC)

The account pauses until 29 December. Branch `claude/final-build-tab2`; session `session_016VpDmkzSGCBLeHyPxxnwRJ`; its hourly check-in `trig_017kEhjSUNMVsYhFvgoRUF8T` is switched off. This file is deleted when the track closes.

## Where it stands

- 26 of 27 steps are done and pushed. Left: **TAB2S12** (acceptance and documents), then closing (CHAIN.md, "A track session", step 6).
- TAB7 (198232f0) and TAB1 finished (3f1acce9, with main 70fff32fe) are merged: a15299b63. The run is paused with no step in progress.
- KTB 10: 0 of 1,000 histories differ. KTB 2 `results`: 0 of 1,000. KTB 4 `tick`: 1,583.67 ms, target 2,000 ms (before the merge of TAB1's end). K1 and K2 were met at TAB2S09, before that merge.
- Fable reviews done: money (TAB2S10b), isolation (TAB2S09), staff access and the merge (`autobuild/reports/TAB2-merge.review.md`: passed, no high or medium finding; it names what it did not look at).

## Not verified

- **No green full `pnpm verify` on the merged code.** The one full run (24 December, before the commit) failed 2 of 85,808 tests: `playbooks/work.test.ts` (its exact list of fleet parts lacked `revenue`; repaired, passes alone) and `tools/db/prune-test-tenants.test.ts` (its limit of 120 s; passes alone; seen in three full runs of this track, the keeper knows).
- No KPI was measured on the merged code, no `pnpm test:e2e`, nothing against the real Stripe (`docs/HUMAN_TODO.md` 43-2).

## How to go on

1. `git pull --no-rebase`; `pnpm install`; `pg_ctlcluster 16 main start`; `pnpm db:setup`; `pnpm db:migrate`, also `--target test` and `--target split`. In a new container: `node autobuild/ab.mjs takeover`, and a check-in of its own.
2. The merge review left nothing to repair; one low note on the source guard of `logged.test.ts` is described in it.
3. While no test runs: `runuser -u postgres -- vacuumdb --full --analyze -d erp_test`. If `prune-test-tenants` fails again, find its cause; never raise its limit.
4. Switch the check-in on; `node autobuild/ab.mjs resume`, `next`: TAB2S12. It is a sonnet step: pause before its gate (`plan.json`, `notes.session.2_sonnet_step`). Code changed since TAB2S11b, so it measures KTB4-tick again.
5. Closing. Archive only this track's files: `autobuild/steps/TAB2*`, `autobuild/steps/tab2-*`, `autobuild/reports/TAB2*`; reports of other tracks stay. The pull request lands after TAB1's (187). `Deploy:` migrations 4310 to 4312, and 4313 (an index built concurrently, outside a transaction); no variable, no start-up check; the staff worker begins to read Stripe's events once a day when `STRIPE_SECRET_KEY` is set.
6. If TAB3 is in main by then, the one that merged second connects the watch and runs KTB 7 and KTB 8 with real figures; KTB4-tick is measured again.
