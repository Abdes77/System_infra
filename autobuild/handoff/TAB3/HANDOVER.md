# TAB3: hand-over at the weekly limit of 25 December 2026, about 21:00 UTC

Chain F has the track on the copy `claude/final-build-tab3-e-f` (never push to `claude/final-build-tab3-e`). The account starts again on Thursday 31 December, 13:00 UTC; check-in trig_01Lu8qZNnid1SddqDMDCKQqW (minute 41) goes on from here. Reports go only to session_016RdqYhGuzd8qWTWriut11c. Read this file, `autobuild/steps/TAB3-session.md`, and the last part of `autobuild/steps/TAB3-notes.md` (chain F's rules, they win).

**20 of 26 steps done. TAB3S12 is built, not reviewed.**

## State of TAB3S12

Its build passed the gate (f737c4a8e, 22:10 UTC; full verify exit 0 in 3,099 s, 99,464 tests). KTB8 0.9727 of its targets, KTB9 0 too late, both faults found. The run is paused before its review: `node autobuild/ab.mjs resume`, `next` prints the review; its range must begin at d2bb5ff90 and end at f737c4a8e. In the merge commit after it lie only this file and merge-plan.md.

**The reviewer looks at** (all in autobuild/reports/TAB3S12.md): the change of the KTB7 judge in tools/kpi/experiments/guard-judge.mjs (one broken history in 1,000, called the judge's mistake: is it?); the limit of the repair in the two watches (one silent test per kind and tick is passed by; more than about eight on the platform would exceed 5 minutes); 20 "measurement broke" rows in docs/KPI_LOG.md; the timer in packages/server/test/billing/revenue-webhook.test.ts (main 67c333883b repairs the same case: at the merge main's side).

## Next, in this order

1. TAB3S12 to its review (opus); while its reviewer works nothing is merged.
2. TAB3S13 (attacks). While its reviewer works: `ab pause`, and the one merge that brings code: first TAB2's closing (origin/claude/final-build-tab2-e, e4b56738c), then `main` (67c333883b or later, bundle 2 is in it). The plan, tried in a worktree: `autobuild/handoff/TAB3/merge-plan.md` (28 and 24 conflicts; `git fetch --unshallow origin` first, without it 87 false ones). Two repairs with cases come with it: the hourly job's `watch` must not apply winners in an account that is not open (tenantPolicyNow), and the lines for `experiment_applies` and `experiments.return_wanted` in export-columns.ts. A stored limit of 0 means none.
3. TAB3S14a, TAB3S14b (the required review; one on Fable under 70 % of the week, see the notes). **After S14b is reviewed: branch and full head to the chain session at once.**
4. S15, S16, closing (CHAIN.md, step 6), draft pull request, "ready" with the `Deploy:` line.

New machine: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, then with `--target test` and `--target split`.

## Goes into the message "ready"

- P7, P8, P9 of part 44, section 8.1, each with file and test (the notes have the two remarks on P8); whether this track pages records by a time (none known).
- Open and safe: a tenant's test that ends as `changed_since` tells no staff member, one tenant's silent watch raises no alert (brief of S14a). A disk stall late in a platform tick can miss the 2 seconds. `KTB4 --part ask` not measured since index 4329 (S15 does it).
- Red once by chance: packages/db/test/migrate/invalid-index.test.ts, "written with names in capitals"; packages/db/test/migrate/migrate.test.ts at 5 s (S12, cause not looked for). (The slow Stripe case of revenue-webhook.test.ts is repaired in main 67c333883b.)
- The full `pnpm verify` takes about 3,500 s against 1,000; the keeper's work.
