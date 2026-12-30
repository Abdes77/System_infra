# TUP3, hand-over (own pages)

Branch `claude/final-build-tup3`. The run is `autobuild/plan.json`, `state.json`, `steps/`; rulings of the plan's review are in `autobuild/PLAN_REVIEW.md`. `state.json` is right when this file is late.

## Where it stands (30 December 2026, 19:05 UTC)
- TUP3S01 closed: built, reviewed, gate green.
- TUP3S02 (table 4730, part `pages`, removal): built. One whole `pnpm verify` ended with exit 0 in 5,456 s on its tree and covers S01 and S02. `state.json` says whether its review is done; until then the review is the next action.
- S03 to S08 not begun. No draft pull request yet.

## What the orchestrator owes
- Before S05: look whether TUP1 is in `main`; if so, correct S05's brief (menu join).
- Before S07: `ab.mjs pause` before S06's last gate, merge `origin/main`, `replan` if needed, `resume`.
- Before S07's review (the independent one): one message to the chain session, then run it on Opus at high.
- Before S08: push, open the one draft pull request on S07's reviewed head.
- A sonnet step that fails once goes to opus, high (`plan.json`, `replan`).
- Order 1199: merge `main` only between two steps until the chain session names the repaired `ab.mjs`.
- Export of own pages: left out by default (C47-7); the owner's answer may come on the board.
- S02's review changed `packages/server-admin/src/lifecycle/export.ts` after the whole run; S03's whole run covers it. S08 must also bring the archive paragraphs of `docs/ARCHITECTURE.md` up to date (add it to S08's brief at the pause before S07).

## The account's limit
When the chain session says 95 percent, the track rests; it is then released to chains E and F (board order 1206), who go on from a copy of this branch: claim it, set `branch` in `plan.json`, `ab.mjs takeover`.

## Go on in a fresh container
`git checkout claude/final-build-tup3 && git pull`, `git fetch --unshallow origin main`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`. If `open-step.patch` is there: `git apply autobuild/handoff/TUP3/open-step.patch`, then delete it. Then `node autobuild/ab.mjs start` (`takeover` only when another session held the run) and `autobuild/ORCHESTRATOR.md`, "The loop".
