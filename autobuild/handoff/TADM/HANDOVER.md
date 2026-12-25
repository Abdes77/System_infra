# TADM: hand-over (kept current; last change 25 December 2026, 14:50 UTC)

Branch `claude/final-build-tadm-e`, track TADM of chain E. Plan: 79 steps. Not in `main`: TADS, for which 39 steps wait.
How many are closed: `node autobuild/ab.mjs status`. On 25 December, 14:15 UTC: 25 (last: TADMS26a). TADMS16c, 16d and 14a, built and reviewed, are joined one
after another by a script without anybody at work until about 18:00 UTC; it stops at the first red. What is closed stands in the git log ("TADMS14a: review" is the last).
The chain session of chain E is `session_01LiNex3EWvEKm6pVDSwp3dq` (board line 888). The track is parked until it writes again (weekly reset: Thursday
31 December, 21:00 UTC). No Fable agent before that. The hourly check-in is `trig_016kPRZFoPH1QMohLrhfW7KA`; it is off while the track is parked.
Read first: `autobuild/steps/TADM-contract.md` sections 1, 3, 5 and 6; `autobuild/PLAN_REVIEW.md`, the part of 25 December 2026.

## Where each step in work is

| Step | State | Where |
| --- | --- | --- |
| TADMS16c, 16d, 14a | built, reviewed (Opus), being joined in this order | their patches, until they are closed |
| TADMS18d | begun, NOT finished, not reviewed | `TADMS18d.patch`; its report in the patch says what is built, tested and owed |

**Parked state:** no step is issued, `ab.mjs` is paused, nothing runs. To go on: `node autobuild/ab.mjs start`, `resume`, `next` (it issues the first open step), then for a patch
"How a step joins", for a step without one its brief. On a new machine the lanes are gone: use the patches.

## How a step joins

1. `node autobuild/ab.mjs next` must have issued the step. To change the plan or the briefs: pause AFTER the review of the step in work was
   issued and before its gate (a pause before that holds back the review too), so that no next step is issued; then `replan`, `resume`, `next`.
2. With the lanes there: `autobuild/steps/join.sh <lane> <step>`. Lanes: 1 = 05d, 2 = 20e, 3 = 05e, 4 = 26a (its HEAD holds 05d as a local commit).
   Without them: `git apply --3way autobuild/handoff/TADM/<step>.patch`, `pnpm install --frozen-lockfile`, copy the report's lines for DECISIONS and FINDINGS
   (join.sh shows how), then `autobuild/steps/lane.sh full sh -c "autobuild/steps/rebuild.sh && node autobuild/steps/tadm-checks.mjs save <step> --report"`.
3. `node autobuild/ab.mjs gate --wait 540`; the tool then asks for the review: put the review report that exists back in place (it may delete an old one)
   and run the gate again. No second review.
4. Take the step's patch out of this folder.

A full run takes about an hour and has the machine alone. After a machine restart: `pg_ctlcluster 16 main start`, `lane.sh up <n>`; the work in a lane stays.

## After these

- `pending-brief-edits.md` is worked in; new points go there.
- Order then, as plan.json has it: 18d, 20d (money: review on Opus with a line in `autobuild/FABLE_OWED.md`, again on Fable after the reset), 06b, 23c, 24a, 11b, 26b, 18e, 25a, 25b, 26c, 06c; then merge `main` and pause for TADS.
- `autobuild/specs/TADM2/SPEC.md`: the invoice comparison, a track of its own after TADM and TADY.

The six patches after TADMS05d apply on it and on each other in the order above without a conflict (tried on 25 December 2026, 10:17 UTC).
