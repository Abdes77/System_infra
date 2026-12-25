# TAB3: hand-over at the weekly limit of 25 December 2026, about 21:00 UTC

Chain F has the track on the copy `claude/final-build-tab3-e-f` (never push to `claude/final-build-tab3-e`). The account starts again on Thursday 31 December, 13:00 UTC; check-in trig_01Lu8qZNnid1SddqDMDCKQqW (minute 41) goes on from here. Reports go only to session_016RdqYhGuzd8qWTWriut11c. Read this file, `autobuild/steps/TAB3-session.md`, and the last part of `autobuild/steps/TAB3-notes.md` (chain F's rules, they win).

**20 of 26 steps done. TAB3S12 is built, not reviewed.**

## State of TAB3S12

If autobuild/state.json shows TAB3S12 with its build passed, the gate ran after this text was written: just go on (`ab start`). Otherwise the commit "TAB3S12: WIP, not reviewed" holds the builder's whole work without its report:
- in the same container with a dirty tree: `git status`, look whether `.tmp/tab3/verify-TAB3S12.log` ends in VERIFY-END and whether autobuild/reports/TAB3S12.md exists; if the builder has stopped, run the gate. Pull the WIP commit in afterwards (`git fetch`, `git merge --no-edit FETCH_HEAD`), its content is the same.
- in a new container: install, databases (as below), `ab start`; the step is issued afresh and its builder finds the code in the tree: it checks it, runs the full verify and writes the report.

Readings so far (docs/KPI_LOG.md): KTB8 0.97 to 0.99 of its targets, KTB9 0 too late; both red before the repairs, by causes in the watch, repaired in packages/server-admin/src/experiments/steps/watch.ts and packages/server/src/experiments/steps/watch.ts with cases. A first full verify began at 20:07 UTC; the builder began a second at 21:05 after a last change, and it had not ended at 21:43.
**For the reviewer, open:** KTB7 read 1 broken history in 1,000 once in this step and 0 in the next run, and tools/kpi/experiments/guard-judge.mjs is changed in this step. It must be shown whether the product or the measure was repaired; a broken history is never settled by a second run.

## Next, in this order

1. TAB3S12 to its review (opus); while its reviewer works nothing is merged.
2. TAB3S13 (attacks). While its reviewer works: `ab pause`, and the one merge that brings code: first TAB2's closing (origin/claude/final-build-tab2-e, e4b56738c), then `main` (67c333883b or later, bundle 2 is in it). The plan, tried in a worktree: `autobuild/handoff/TAB3/merge-plan.md` (28 and 24 conflicts; `git fetch --unshallow origin` first, without it 87 false ones). Two repairs with cases come with it: the hourly job's `watch` must not apply winners in an account that is not open (tenantPolicyNow), and the lines for `experiment_applies` and `experiments.return_wanted` in export-columns.ts. A stored limit of 0 means none.
3. TAB3S14a, TAB3S14b (the required review; one on Fable under 70 % of the week, see the notes). **After S14b is reviewed: branch and full head to the chain session at once.**
4. S15, S16, closing (CHAIN.md, step 6), draft pull request, "ready" with the `Deploy:` line.

New machine: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, then with `--target test` and `--target split`.

## Goes into the message "ready"

- P7, P8, P9 of part 44, section 8.1, each with file and test (the notes have the two remarks on P8); whether this track pages records by a time (none known).
- Open and safe: a tenant's test that ends as `changed_since` tells no staff member, one tenant's silent watch raises no alert (brief of S14a). A disk stall late in a platform tick can miss the 2 seconds. `KTB4 --part ask` not measured since index 4329 (S15 does it).
- Red once by chance: packages/db/test/migrate/invalid-index.test.ts, "written with names in capitals". (The slow Stripe case of revenue-webhook.test.ts is repaired in main 67c333883b.)
- The full `pnpm verify` takes about 3,500 s against 1,000; the keeper's work.
