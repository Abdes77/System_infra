# Track TAS5: where the run stands (paused 24 December 2026, about 07:35 UTC)

Paused by chain A: its account rests from about 08:30 UTC until Tuesday 29 December 2026, 16:00 UTC. The board says who holds the
track meanwhile. Nothing is running and nothing is unreviewed; everything is on this branch.

- Done, reviewed where the plan asks for it, 11 of 20: TAS5S01, S02r, S03r, S04, S05, S06, S06a, S07r, S08r, S09r, S10r.
- Next: **TAS5S11r** (`screens.sharedGet`, clause 5.7), not started. Then S12r, S13r, S18, S19, S20, S14r (independent review),
  S16r, S17r.
- New on 24 December: TAS5S18 to S20, the screens of the track (order 79). The plan was reviewed by an agent that did not write
  it; the findings and answers are in `autobuild/PLAN_REVIEW.md`. TAS5S12r got one test more (the review of TAS5S10r asked for it).

To resume, in this order:

1. `git pull --no-rebase`; `pg_ctlcluster 16 main start`; in a new container also `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`.
2. Merge `origin/main` before the next step (last merged: d156b873f; main was cc4631227 at the pause), run the checks, push.
   `autobuild/reports/merge-main-d156b873f.md` says how the conflicts were settled the last time.
3. `node autobuild/ab.mjs resume`, then `next` (in a new session `takeover`). The check-in
   `trig_01WNx1yjAFd5Son71rAPSeqK` belongs to the session that ran this track until now: only that session switches it on again.

Traps:

- Briefs and plan change only while the run is paused between two steps; then `validate`, commit, `replan`, `resume`.
- `tools/db/prune-test-tenants.test.ts` misses its own 120 s in some full verify runs. Run it alone more than 5 minutes later,
  then the whole verify again. Limit and test stay as they are.
- K1 takes about 310 s by the clock, over its 240 s, with 0 leaks. The limit is unchanged.
- When TAS5S11r is done, compare the answer of `sharedGet` with the table in `autobuild/steps/TAS5S18.md` before that step starts.
- TAS5S14r: the way to its Fable review is `autobuild/SPEC.md`, "Independent review".
- TUI01 rebuilds the sign-in page and the shell: expect conflicts in `login.tsx` and `router.tsx`. It has to keep the search
  member `shared` of `/login` and add the menu entry for `/settings/shared`; chain A has both notes, and the one for TAS7.
- `assistant.share` stays off. Until TAS7 is in `main` a first share can only be made through the API.

Findings outside the track: F-TAS5-1 to F-TAS5-4 in `autobuild/FINDINGS.md`.
