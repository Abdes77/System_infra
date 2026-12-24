# Hand-over of track TSI1, 24 December 2026, before chain A's pause

Branch `claude/final-build-tsi1-a`. Read `autobuild/PLAN_NOTES.md` ("Actions you must take") before anything else: it corrects the
models `ab.mjs` prints and says when `main` is merged. Continue with `node autobuild/ab.mjs takeover`, then `resume`, then `start`.

## Where it stands

- Done, reviewed, pushed: S02 (recorded requests), S03 (platform tables and functions), S04 (units), S05 (registering). 4 of 16.
- **S06 (picking a version, the record): built, NOT reviewed.** See "S06" below.
- Next after S06's review: S08, S07, S09, S10, S11, S12, S10a, S10b, S10c, S13, S14 (order of the plan).

## S06

- The work is `autobuild/handoff/TSI1S06-wip.patch` (made on 7e34cc7fd, applies with `git apply`). If the branch has a commit
  `TSI1S06: Picking a version, ...` the gate took the work after this was written: then delete the patch, do not apply it.
- Without that commit: check out the branch, `git apply` the patch, run the full verify (below), then the gate.
- Its own checks are green (95 tests, also with split databases; typecheck, lint, check). Two full `pnpm verify` were RED, on time limits in
  files the step does not touch: `tools/db/prune-test-tenants.test.ts` (both times, 120 s), `packages/server/test/auth/signin-takeover.test.ts`,
  `packages/server/test/connectors/leak.test.ts`, `packages/blocks/test/chat/markup.test.ts`; each passed alone. The builder's report first
  line is DONE and says this. So the gate's check `verified TSI1S06` fails until one full run is green.
- A third full run, on local databases made anew (`node autobuild/steps/tsi1-checks.mjs remake-dbs`), began at 07:36 UTC. Result: at the end of this file.
- For the reviewer: the savepoint is an `exception` block inside the database, not one from the process as in `arm.ts`; a touch can be
  counted twice when another run of the unit wrote in between; `registry.test.ts` starts its import walk at `hash.ts`; `fast-check` is a
  new development dependency of `packages/server`.

## Traps

- Local databases that knew an earlier 4401: `remake-dbs` (the review of S03 changed it). In a fresh container `pnpm db:setup && pnpm db:migrate` is enough.
- The full run takes 37 to 41 minutes here. The test database grows with closed test tenants and slows down; order 260 point 5 says `main`
  repairs that by itself. `main` is merged once, before S13 (PLAN_NOTES, action 4); order 198 and 260 list what changes for tests then.
- Never two vitest runs side by side: each closes the stale test tenants of the other.
- `replan` is refused while a step is open: `pause`, run the gate, change the plan, `replan`, `resume`.
- S10's brief was changed after S05's review: a put-back also sets aside a waiting base (rule 4), and two known limits go to S14.
- This branch holds TSI0 (pull request 165), the part 58 design (168) and the shared staff page parts of TUI08 and TUI19 (442d25f13).
  TKNW2 is in `main` since 3dc414200. TSI1's pull request comes after 165.
- Reviews on Fable: S08 and S10 only (and S11 if it repairs product code), under 70 % of the account's Fable usage; 13 % on 23 December.
- Check-in of the first session: `trig_019QS6XVwMWvhkh9p3WTEVso`, switched off at the pause; a new session makes its own.

