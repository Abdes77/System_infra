# TUP1, hand-over to another chain

Written 30 December 2026, 20:35 UTC. The track (part 47: each user's own order and hiding over the role's app) is released on the board (order 1206). The session that wrote this pushes nothing more to `claude/final-build-tup1`; whoever goes on works on a copy, `claude/final-build-tup1-<chain>`.

## Where it stands: 3 of 11 steps closed, the fourth half done

| Step | Closed at | Independent review | GitHub's whole run |
| --- | --- | --- | --- |
| TUP1S01, the lists of blocks | c462033aae | autobuild/reports/TUP1S01.review.md | all 15 jobs green on a9739b81a6 |
| TUP1S02, laying together | d18d81612f | autobuild/reports/TUP1S02.review.md | all 15 jobs green on d18d81612f |
| TUP1S03, changing, cutting, what must stay | d1ccbdb368 | autobuild/reports/TUP1S03.review.md | all 15 jobs green on d1ccbdb368 |

The proofs are autobuild/reports/TUP1S0?.verify.md. TUP1S05 to TUP1S10 are planned (plan reviewed by three readers, autobuild/PLAN_REVIEW.md) and not begun. Nothing of the track is in use yet: no table, no procedure, nothing drawn.

**TUP1S04 (KUP1 and KUP9, generated proofs) is NOT done, not reviewed, and no KPI reading of it counts.** Its work is autobuild/wip/TUP1S04.patch (tests only; it applies to the head of this branch), its state and what to do next is autobuild/wip/TUP1S04.md. In short: both proofs were green in 41 s before a last small change; typecheck, lint, check and the step's own case checks have not run on it; two debug lines must come out; and switching off `anchored` in packages/config/src/personal/ops.ts turns no generated test red. That last one is an open gap of the proof, not yet explained.

## The exact next commands

1. Claim TUP1 on the board with `--branch claude/final-build-tup1-<chain>`; make that branch from the head of this one; set `"branch"` in autobuild/plan.json to its name; commit.
2. `git fetch --unshallow` (when shallow), `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
3. A check-in of your own, `node autobuild/ab.mjs takeover`, `node autobuild/ab.mjs watchdog <id>`, `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs start`: it prints the build of TUP1S04.
4. Before you start that builder: `git apply autobuild/wip/TUP1S04.patch`, and add one sentence to its prompt: "The step was begun: read autobuild/wip/TUP1S04.md first and go on from the files in the tree." When the step is closed, delete both wip files in the gap after it.
5. The loop is autobuild/ORCHESTRATOR.md; autobuild/steps/TRACK_SESSION.md beside it says when to start and read a whole run and what to do when it is red.

## What to know

- Whole runs: one a step, on GitHub, by draft pull request 328 (closed on purpose: reopen it on a step's closing commit, close it when the 13 jobs are listed, then `node autobuild/steps/tup1-checks.mjs remote <group>`). A copy of the branch needs a draft pull request of its own, "draft, not for the lane" in its first line. The last gate of the next step asks for the proof; TUP1S04 shares TUP1S05's. Order 1214 allows reviewed steps that stand on each other to share one run; the plan does not use it.
- Gap between two steps: `ab.mjs pause "<reason>"` before the last gate of a step.
- `main`: 4695771d6c is merged in. c7222eda3e and later are not; it merged without a conflict at 19:23 UTC and brings the repaired autobuild/ab.mjs (order 1216). Do it in a gap, before TUP1S07 at the latest, whose files the shell shares.
- The sister track TUP3 (own pages) is saved on its own branch; whichever lands second joins `own.pages` (Q47.306).

## What is owed

- **The final independent review of permissions** (TUP1S09; docs/REQUIREMENTS.md section 12): the whole range, by an agent that has not seen the work. Before it starts, the chain session gets a message; it runs on the plan's setting with a line in autobuild/FABLE_OWED.md unless the chain session says otherwise.
- Unproven: KUP1, KUP9, KUP4, KUP5, K1 and K2 with this track's cases, K3, K5, K6, the browser suite on the finished track.
- Finding TUP5-F6 (gone_since) is repaired in TUP1S05, not yet.
- At closing: this page goes to autobuild/archive/TUP1/HANDOVER.md; Deploy: migration 4710, additive (from TUP1S05 on); no variable, no start-up check. The report's line `Screens owed:` goes to the chain session.
