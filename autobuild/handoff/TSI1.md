# Hand-over of track TSI1, 24 December 2026, before chain A's pause

Branch `claude/final-build-tsi1-a`. Read `autobuild/PLAN_NOTES.md` ("Actions you must take") before anything else: it corrects the
models `ab.mjs` prints and says when `main` is merged. Continue with `node autobuild/ab.mjs takeover`, then `resume`, then `start`.

## Where it stands

- Done, reviewed, pushed: S02 (recorded requests), S03 (platform tables and functions), S04 (units), S05 (registering). 4 of 16.
- **S06 (picking a version, the record): built and committed, NOT reviewed.**
- Next after S06's review: S08, S07, S09, S10, S11, S12, S10a, S10b, S10c, S13, S14 (order of the plan).

## S06

- Built, its gate passed and it is committed (`TSI1S06: Picking a version, ...`). **The next action is its review** (Opus, high):
  `node autobuild/ab.mjs next` prints it after `resume`.
- Two full runs of `pnpm verify` were red on time limits in files the step does not touch (`tools/db/prune-test-tenants.test.ts` both
  times); the third, on local databases made anew with nothing else running, ended with exit 0 in 2,596 s (78,656 passed, 0 failed).
- For the reviewer: the savepoint is an `exception` block inside the database, not one from the process as in `arm.ts`; a touch can be
  counted twice when another run of the unit wrote in between; `registry.test.ts` starts its import walk at `hash.ts`; `fast-check` is a
  new development dependency of `packages/server`.

## Traps

- Local databases that knew an earlier 4401: `remake-dbs` (the review of S03 changed it). In a fresh container `pnpm db:setup && pnpm db:migrate` is enough.
- The full run takes 37 to 47 minutes here. The test database grows with closed test tenants and slows down; order 260 point 5 says `main`
  repairs that by itself. `main` is merged once, before S13 (PLAN_NOTES, action 4); order 198 and 260 list what changes for tests then.
- Never two vitest runs side by side: each closes the stale test tenants of the other.
- `replan` is refused while a step is open: `pause`, run the gate, change the plan, `replan`, `resume`.
- S10's brief was changed after S05's review: a put-back also sets aside a waiting base (rule 4), and two known limits go to S14.
- This branch holds TSI0 (pull request 165), the part 58 design (168) and the shared staff page parts of TUI08 and TUI19 (442d25f13).
  TKNW2 is in `main` since 3dc414200. TSI1's pull request comes after 165.
- Reviews on Fable: S08 and S10 only (and S11 if it repairs product code), under 70 % of the account's Fable usage; 13 % on 23 December (read it again).
- Check-in of the first session: `trig_019QS6XVwMWvhkh9p3WTEVso`, switched off at the pause; a new session makes its own.
