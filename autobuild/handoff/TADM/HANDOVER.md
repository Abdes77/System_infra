# TADM: hand-over (kept current; last change 25 December 2026, 11:25 UTC)

Branch `claude/final-build-tadm-e`, track TADM of chain E. Plan: 79 steps, 22 closed (last: TADMS05d). Not in `main`: TADS, for which 39 steps wait.
The chain session of chain E is `session_01LiNex3EWvEKm6pVDSwp3dq` (board line 888). No Fable agent before 31 December, 21:00 UTC.
Read first: `autobuild/steps/TADM-contract.md` sections 1, 3, 5 and 6; `autobuild/PLAN_REVIEW.md`, the part of 25 December 2026.

## Where each step in work is

| Step | State | Where |
| --- | --- | --- |
| TADMS20e | built, reviewed (Fable), issued; its full verify starts now | `TADMS20e.patch` |
| TADMS05e | built, reviewed | `TADMS05e.patch` |
| TADMS26a, 14a, 16d, 16c | built, reviewed; start from TADMS05d | their patches |

Order of joining: 20e, 05e, 26a, 16c, 16d, 14a, one at a time.

## How a step joins

1. `node autobuild/ab.mjs next` must have issued the step. Before the gate that closes a step: `ab.mjs pause`, so that no next step is issued
   while the plan or the briefs still change; then `replan`, `resume`, `next`.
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

The six patches after TADMS05d apply on it and on each other in the order above without a conflict (tried on 25 December 2026, 10:17 UTC).
