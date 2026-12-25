# TADM: hand-over (last change 25 December 2026, 17:10 UTC)

Branch `claude/final-build-tadm-e`, track TADM of chain E. **28 of 79 steps are closed**, the last TADMS14a (20f13f0f12); each has its full `pnpm verify` with exit 0. Of the
other 51, 12 can be built now and 39 wait for TADS, which is not in `main`. The branch holds `main` fccd63fb6.
The chain session of chain E is `session_01LiNex3EWvEKm6pVDSwp3dq` (board line 888). The track is parked until it writes again (weekly reset: Thursday
31 December, 21:00 UTC). No Fable agent before that. The hourly check-in `trig_016kPRZFoPH1QMohLrhfW7KA` is switched off: switch it on again.
Read first: `autobuild/steps/TADM-contract.md` sections 1, 3, 5 and 6; `autobuild/PLAN_REVIEW.md`, the part of 25 December 2026.

## Where each step in work is

| Step | State | Where |
| --- | --- | --- |
| TADMS18d | begun, NOT finished, not reviewed | `TADMS18d.patch`; its report in the patch says what is built, tested and owed |

**Parked state:** no step is issued, `ab.mjs` is paused, no agent, server or database runs, no step waits as a finished patch.

**The first moves.** (1) `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs start`. (2) While nothing is issued: put `pending-brief-edits.md` into the briefs, and in
plan.json TADMS18d before TADMS06b; validate, commit, `replan`. (3) Finish TADMS18d in lane 1 (or a new lane from the patch): what is owed stands at the end of its report. Its
money review, then the join. (4) Then TADMS20d, and the rest in the order of plan.json.

## How a step joins

1. `node autobuild/ab.mjs next` must have issued the step. To change the plan or the briefs: pause AFTER the review of the step in work was
   issued and before its gate (a pause before that holds back the review too), so that no next step is issued; then `replan`, `resume`, `next`.
2. With the lanes there: `autobuild/steps/join.sh <lane> <step>`. Lane 1 = TADMS18d; the lanes 2 to 7 hold closed steps
   and can be used again (`git reset`, `checkout`, `clean` in them, then `lane.sh reset <n>`).
   Without them: `git apply --3way autobuild/handoff/TADM/<step>.patch`, `pnpm install --frozen-lockfile`, copy the report's lines for DECISIONS and FINDINGS
   (join.sh shows how), then `autobuild/steps/lane.sh full sh -c "autobuild/steps/rebuild.sh && node autobuild/steps/tadm-checks.mjs save <step> --report"`.
3. `node autobuild/ab.mjs gate --wait 540`; the tool then asks for the review: put the review report that exists back in place (it may delete an old one)
   and run the gate again. No second review.
4. Take the step's patch out of this folder.

A full run takes about an hour and has the machine alone. After a machine restart: `pg_ctlcluster 16 main start`, `lane.sh up <n>`; the work in a lane stays.

## After TADMS18d and 20d

- Free without TADS: 06b, 23c, 24a, 11b, 26b, 18e, 25a, 25b, 26c, 06c; then merge `main` (see `pending-brief-edits.md`) and pause for TADS.
- `autobuild/specs/TADM2/SPEC.md`: the invoice comparison, a track of its own after TADM and TADY (KAD53).
- Owed on Fable after the reset: nothing for closed steps (07c and 20e had theirs).
