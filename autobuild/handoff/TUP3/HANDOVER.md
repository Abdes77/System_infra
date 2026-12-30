# TUP3, hand-over (own pages)

Branch `claude/final-build-tup3`. The run is `autobuild/plan.json`, `state.json`, `steps/`; rulings of the plan's review are in `autobuild/PLAN_REVIEW.md`. `state.json` is right when this file is late.

## Where it stands (30 December 2026, 17:20 UTC)
- TUP3S01 closed: built, reviewed, gate green. Its whole run is deferred to TUP3S02 by the plan, so no whole verify has proved it yet.
- TUP3S02 (table 4730, part `pages`, removal): being built, not gated, not reviewed. Its unfinished work is saved in `autobuild/handoff/TUP3/open-step.patch` when that file is there.
- S03 to S08 not begun. No draft pull request yet.

## What the orchestrator owes
- Before S05: look whether TUP1 is in `main`; if so, correct S05's brief (menu join).
- Before S07: `ab.mjs pause` before S06's last gate, merge `origin/main`, `replan` if needed, `resume`.
- Before S07's review (the independent one): one message to the chain session, then run it on Opus at high.
- Before S08: push, open the one draft pull request on S07's reviewed head.
- A sonnet step that fails once goes to opus, high (`plan.json`, `replan`).
- Order 1199: merge `main` only between two steps until the chain session names the repaired `ab.mjs`.
- Export of own pages: left out by default (C47-7); the owner's answer may come on the board.

## The account's limit
At 95 percent of the week, at the latest 30 December 19:00 UTC, the track rests until Tuesday 5 January 21:00 UTC.

## Go on in a fresh container
`git checkout claude/final-build-tup3 && git pull`, `git fetch --unshallow origin main`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`. If `open-step.patch` is there: `git apply autobuild/handoff/TUP3/open-step.patch`, then delete it. Then `node autobuild/ab.mjs start` (`takeover` only when another session held the run) and `autobuild/ORCHESTRATOR.md`, "The loop".
