# TADM: hand-over (kept current; last change 25 December 2026, 08:46 UTC)

Branch `claude/final-build-tadm-e`, track TADM of chain E. Plan: 79 steps, 20 closed (last: TADMS07b). Not in `main`: TADS, for which 39 steps wait.
Read first: `autobuild/steps/TADM-contract.md` sections 1, 3, 5 and 6; `autobuild/PLAN_REVIEW.md`, the part of 25 December 2026.

## Where each step in work is

| Step | State | Where |
| --- | --- | --- |
| TADMS07c | built, reviewed (Fable). Judged by the plan it was issued with, so plan.json, steps/ and specs/TADM2 stand at their OLD form on the branch until it is closed: then `git checkout 189cf82a6 -- autobuild/plan.json autobuild/steps autobuild/specs/TADM2`, `node autobuild/ab.mjs replan` | main checkout, uncommitted; `TADMS07c.patch` |
| TADM-F34 | the wire repair taken out of 07c (reviewed with it); goes into TADMS05d, whose brief must own its four files | `F34-wire.patch` |
| TADMS05d | built, reviewed (Opus), joins next | `TADMS05d.patch` |
| TADMS05e | built, reviewed (Opus) | `TADMS05e.patch` |
| TADMS20e | built (money repairs), review on Fable running | `TADMS20e.patch`, before its review |
| TADMS26a | built, reviewed (Opus); needs TADMS05d | `TADMS26a.patch` |
| TADMS16d, TADMS14a | built, NOT reviewed; start from TADMS05d | `TADMS16d.patch`, `TADMS14a.patch` |
| TADMS16c | being built in lane 7 | lane 7 |

Order of joining: 07c, 05d, 05e, 20e, 26a, one at a time. Nothing new is started before.

## How a step joins

1. `node autobuild/ab.mjs next` must have issued the step. After TADMS07c closes, run `node autobuild/ab.mjs replan` once: the tool has not taken
   in the new plan yet (it refuses while a step is in work).
2. With the lanes there: `autobuild/steps/join.sh <lane> <step>`. Lanes: 1 = 05d, 2 = 20e, 3 = 05e, 4 = 26a (its HEAD holds 05d as a local commit).
   Without them: `git apply --3way autobuild/handoff/TADM/<step>.patch`, `pnpm install --frozen-lockfile`, copy the report's lines for DECISIONS and FINDINGS
   (join.sh shows how), then `autobuild/steps/lane.sh full sh -c "autobuild/steps/rebuild.sh && node autobuild/steps/tadm-checks.mjs save <step> --report"`.
3. `node autobuild/ab.mjs gate --wait 540`; the tool then asks for the review: put the review report that exists back in place (it may delete an old one)
   and run the gate again. No second review.
4. Take the step's patch out of this folder.

A full run takes about an hour and has the machine alone. After a machine restart: `pg_ctlcluster 16 main start`, `lane.sh up <n>`; the work in a lane stays.

## After these

- `pending-brief-edits.md`: work it into the briefs before the step it names is built.
- Order then: 18d, 20d (money, Fable reviews), 16c, 16d, 06b, 14a, 23c, 24a, 11b, 26b, 18e, 25a, 25b, 26c, 06c; then merge `main` and pause for TADS.
- `autobuild/specs/TADM2/SPEC.md`: the invoice comparison, a track of its own after TADM and TADY.
