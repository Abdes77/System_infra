# Track TSCH2: paused at the owner's request (22 December 2026)

"pause all the sessions for now until I coordinate the work between the 3 accounts", passed on by
session_016VpDmnaWtSiqbzQitK2wtr at 16:33 UTC. Resume only on the owner's word.

- **Where it is:** 0 of 15 steps done. TSCH2S01 is issued as attempt 1, but its builder never
  worked: the weekly limit stopped it on 18 December before it changed a file. No attempt is lost.
- **Done:** the plan, briefs and plan review (18 December); one clean merge of origin/main 6befe96fa
  (merge commit f77e45d8103e4d5dc37437aa3e5af1c3b51a2b01, no conflicts); the plan and all briefs corrected against that main
  (`autobuild/PLAN_REVIEW.md`, "Second look after the merge of main"; new shared brief
  `autobuild/steps/TSCH2-common.md`). `ab.mjs validate`: 0 errors, 0 warnings.
- **Patch:** none. There is no product code yet, and nothing unfinished is outside this commit.
- **Measured on the merged tree, no need to repeat (reported by the plan agent):** typecheck, lint and
  check pass; restore tests with tenant-tables 83 s; schedule and scheduling 35 s; inbox/ai 55 s;
  isolation jobs and schedule, procedures/schedule, billing matrix and connectors 84 s; schedule and
  inbox tables 7 s; all passed.
- **Not measured:** K1 (stopped at about 220 s, no reading), K2, K4, full `pnpm verify`, e2e. In files
  the merge left unchanged, the line numbers in the briefs were spot-checked, not all read.

## To know when resuming

- Not merged again until the chain session says the track is at the head of the lane.
- `ab.mjs replan` refuses while TSCH2S01 is issued. `takeover --lean` re-issues it with a fresh guard,
  so the changed briefs are not taken for tampering. The step's base commit is older than the merge;
  the reviewer note in `TSCH2S01.md` covers that.
- The restore swap still takes no booking lock on main: TSCH2S07b is still needed.
- K1 has a 240 s limit in the acceptance suites and its last recorded run took 218.8 s.
- TSCH2S09 runs the full `pnpm verify` directly, because `accept:run` stops it at 1,000 s. Its time must
  be reported as measured, never as within the limit when it is not. If the keeper has verify under
  1,000 s by then, put it back into `accept:run`.
- `report.mjs --extras` already fails on main ("no row for suite kpi:ai"); not this track's.
- `findings.mjs` accepts only digits in finding ids, so the track uses F-3730 to F-3739.
- The port source is a scratch clone and may be gone: `git clone --depth 1 --branch claude/autobuild
  https://github.com/Abdes77/customer-support` (commit 5e75fe36).
- The check-in `trig_01QToSrHSZi6FBr9f5aNJdMd` is disabled: enable it again on resume.

## Overlap with other tracks

- TINB4 and TKNW2 also extend `decideTurn`'s tools and the turn prompt (TSCH2S05b, TSCH2S05c).
- TINB4's `inbox.leads.merge` must repoint `schedule_holds.lead_id` under the booking lock.
- TSCH2 needs no `inbox.*` key on; none may go on before TINB2 merges.

## Next command

```
pg_ctlcluster 16 main start
node autobuild/ab.mjs resume
node autobuild/ab.mjs takeover --lean
node autobuild/ab.mjs watchdog trig_01QToSrHSZi6FBr9f5aNJdMd
node autobuild/ab.mjs start      # prints the build action of TSCH2S01
```
