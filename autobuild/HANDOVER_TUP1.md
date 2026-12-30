# TUP1, hand-over (kept true at each gap between steps)

Written 30 December 2026, 17:35 UTC. `autobuild/state.json` is right where this page is late.

- Steps closed: TUP1S01 (c462033aae, reviewed). Main 4695771d6c merged after it (a9739b81a6): typecheck and the 13 cases of TUP1S01 green on the merged tree.
- GitHub's whole run for TUP1S01: run 52803354860 on a9739b81a6, started 17:32 UTC; not read yet. Read it with `node autobuild/steps/tup1-checks.mjs remote TUP1S01`; the last gate of TUP1S02 asks for it.
- Draft pull request 328, closed on purpose: it is reopened for each whole run and closed when the jobs are listed (autobuild/steps/TRACK_SESSION.md). It starts no run while the branch conflicts with `main`; then merge `main` first, between two steps only.
- Next step: TUP1S02.
- Limits of the account: no new step after 18:30 UTC on 30 December; at rest from 19:00 UTC until Tuesday 5 January 2027, 21:00 UTC. Until then a check-in answers with one line.

## To go on

`git pull`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, then `node autobuild/ab.mjs resume` and `node autobuild/ab.mjs start` (a session that is not the runner: `takeover` first), then the loop of autobuild/ORCHESTRATOR.md with autobuild/steps/TRACK_SESSION.md beside it. Check-in of this session: trig_01Ut5rAgphSKrFE4z1NvSGN4, minute 51.

## At closing

Move this page into autobuild/archive/TUP1/ as HANDOVER.md. Deploy: migration 4710 (from TUP1S05 on), additive; no variable, no start-up check.
