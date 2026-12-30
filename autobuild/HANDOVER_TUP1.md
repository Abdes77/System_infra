# TUP1, hand-over (kept true at each gap between steps)

Written 30 December 2026, 19:28 UTC, for somebody who never saw this session. `autobuild/state.json` is right where this page is late.

## What is proved, and on which commit

| Step | Closed at | Independent review | GitHub's whole run |
| --- | --- | --- | --- |
| TUP1S01, the lists of blocks | c462033aae | autobuild/reports/TUP1S01.review.md | green, all 15 jobs, on a9739b81a6 (autobuild/reports/TUP1S01.verify.md) |
| TUP1S02, laying together | d18d81612f | autobuild/reports/TUP1S02.review.md | green, all 15 jobs, on d18d81612f (autobuild/reports/TUP1S02.verify.md) |
| TUP1S03, changing, cutting and what must stay | d1ccbdb368 | autobuild/reports/TUP1S03.review.md (one fault repaired: the last visible column, tab or item could vanish) | run 52823032099 on d1ccbdb368, started 19:26 UTC, NOT READ YET |

Main 4695771d6c is merged in (a9739b81a6), between steps 1 and 2. Main c7222eda3e holds the repaired autobuild/ab.mjs (order 1216); it is not merged yet and merges without a conflict (looked at 19:23 UTC): do it in a gap before TUP1S07 at the latest. All other steps (TUP1S04 to TUP1S10) are planned, reviewed as a plan, and not built unless autobuild/state.json says so.

## The exact next commands

1. `git fetch origin && git checkout claude/final-build-tup1 && git pull` (another chain: a copy named claude/final-build-tup1-<chain>, that name as `branch` in autobuild/plan.json, claimed on the board), `git fetch --unshallow`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. `node autobuild/steps/tup1-checks.mjs remote TUP1S03` once that run has ended: it writes the proof that the last gate of TUP1S04 asks for.
3. `node autobuild/ab.mjs takeover` (another session only), `node autobuild/ab.mjs resume` when it is paused, `node autobuild/ab.mjs start`: it prints the next action.
4. The loop is autobuild/ORCHESTRATOR.md; what it does not print (when to start a whole run, how to read it, what to do when it is red) is autobuild/steps/TRACK_SESSION.md. An open step may have a rescue copy under autobuild/wip/.

## What to know

- The step under way at 19:30 UTC is TUP1S04, the generated proofs; when it was cut off, what it wrote is autobuild/wip/TUP1S04.patch, or nothing: then it begins anew.
- Draft pull request 328 is closed on purpose: it is reopened for each whole run and closed when the jobs are listed, so that a later push cancels nothing. It starts no run while the branch conflicts with `main` (docs/DECISIONS.md is the usual place: keep both sides); then merge `main` first, between two steps only.
- To get a gap between steps: `ab.mjs pause "<reason>"` before the last gate of a step.
- Before TUP1S09 the chain session gets a message. The join with TUP3 (own pages) belongs to whichever track lands second.
- Check-in of the session that wrote this: trig_01Ut5rAgphSKrFE4z1NvSGN4, minute 51. After a takeover it does nothing.

## At closing

Move this page into autobuild/archive/TUP1/ as HANDOVER.md. Deploy: migration 4710 (from TUP1S05 on), additive; no variable, no start-up check.
