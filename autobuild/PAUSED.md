# TS6B: hand-over (chain F, 25 December 2026)

Chain F runs this track on claude/final-build-ts6b-f, session_016RdqYkCG2fnqMmAm5M3G65, check-in
trig_019Ns34vZF1jbAgWZ46YsX8Z (minute 2). It reports to session_016RdqYhGuzd8qWTWriut11c.

- Done and reviewed: TS6BS01 to TS6BS13; the merges of TS7B (b0c04a8bf) and main b069e2035
  (autobuild/reports/TS6BmergeTS7B.md, TS6BmergeTS7Bmain.review.md). Full `pnpm verify` on 3c9b4882b: exit 0, 3,097 s.
- TS6BS13a (the join, first part) done and reviewed; the repairs of autobuild/reports/TS6BmergeRepairs.review.md are in.
- TS6BS13b (the join, second part) done and reviewed; `pnpm verify` exit 0 in 2,441 s in its build.
- Stop B: the security review ran on Opus (autobuild/reports/TS6B-security-review.md); again on Fable before the track lands (FABLE_OWED.md).
- To write into autobuild/FINDINGS.md at the closing: TS7B-F3, F5 and F6 are closed by TS6BS13b (its report).
- TS6BS14 and TS6BS14a done and reviewed (20 of 25 steps). Main 25691b4a5 (TS6C) and main 1a94b9df1 are merged, tested and
  independently reviewed (autobuild/reports/TS6BmergeMain1a94b.md and .review.md); the review's repairs M1 to M6 are joined in
  0e09d996d with their tests green. The next full `pnpm verify` on them is TS6BS14b's.
- STOPPED on 25 December 2026, about 21:00 UTC, by the account's weekly limit (open again 31 December, 13:00 UTC), in the middle
  of TS6BS14b's build (attempt 1). Every repair is built, `pnpm verify` exit 0 in 3,731 s; the report is missing. The code is the commit "WIP, not reviewed"; what is done and what is open stands in
  autobuild/steps/TS6BS14b.handover.md. Nothing of it was reviewed and its gate did not run.
  Go on: `pg_ctlcluster 16 main start`; in a new container first the setup of docs/HOWTO.md (`pnpm install`, `pnpm db:setup`);
  `node autobuild/ab.mjs takeover` when the session is another one, else `start`; `next` gives TS6BS14b's builder again: its prompt
  gets one more sentence, "read autobuild/steps/TS6BS14b.handover.md first and go on from there". The gate comes after its report.
- Before the last gate of TS6BS14b: `ab.mjs pause`; after it `git apply autobuild/wip/briefs-6.patch` (made on e04fb3284; corrects the
  briefs 14c, 14d, 15, 16, plan.json and the check `suites`; reviewed: SOUND WITH REPAIRS, all repairs are in, the last tightening
  was not read again), `validate`, `replan`, delete autobuild/wip/ and the handover file, commit, `resume`.
  autobuild/wip/suites-cases.mjs.txt holds the 31 planted cases of that check.
- Left: 14b (built, no report, no gate, no review), 14c, 14d, 15, 16, the closing.
  The order and the traps: autobuild/steps/ORCHESTRATOR_NOTES.md.
- Chain F builds C12, C17, C19 and C21 of the security review itself: claude/chain-f-repairs-18.
- Known red, not this track's: `stack.slow.test.ts` in the last week of a month (TS6B-F9), `pg-local.slow.test.ts` (TS6B-F8).
- K1 376 s of 240 and K2 121 s of 100 with every case passed: order 327 holds.
- After a stop: `pg_ctlcluster 16 main start`, `node autobuild/ab.mjs resume` when paused, `node autobuild/ab.mjs start`, then the loop of autobuild/ORCHESTRATOR.md.
- To tell the chain session: the track is archived (TS7C waits for it); state of the acceptance budget (12,596 of 12,600 s).
