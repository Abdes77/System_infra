STATUS: DONE

Merge of main c504fa1d67 (bundle 14: repairs of chance failures, the limits of signed webhooks, the public links a restore ends) into `claude/final-build-tui02-e-a`, 30 December 2026, commit 038757541c, after TUI02S08a and TUI02S08b. The whole verify was not run here: the session starts it.

## Joined by hand

- `packages/server/test/billing/{advance-support,advance-notices,advance-notices.slow}.ts`: main's `holdSweep` over `holdLock`; the track's own `sweepTurn` is gone.
- `docs/DECISIONS.md`: both sides, main's first.

**Silent join, repaired:** `packages/server/test/billing/ended-debt.test.ts` was joined without a conflict and then took both turns, one of them from a function that is gone. It is main's file now.

Read and right without a change: every line either side added is still there, apart from the turn-taking above; `packages/server/src/testing.ts` has main's `waitForLock` and the track's `access.tags`; `access.tags` is the last feature key; `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` of `autobuild/` are the track's. No frozen contract changed on main's side; the check `frozen` passes. `react-dom` moved to the dependencies of `packages/runtime` with main's lockfile; no migration came.

## Results

| What | Result |
| --- | --- |
| server billing, tenant-payments/notices, request-path, portal; db; server-admin fleet, restore, upgrades, trials, revenue, overrides; two client files; tools/portal | 372 files, 7,533 passed |
| builder, blocks list, runtime, i18n, config, three client files | 342 files, 8,442 passed |
| browser: the seven specs of TUI02S08a and S08b | 21 passed |
| typecheck, lint, check | exit 0 |

## First load

Main c504fa1d67, five builds in a clean worktree: 340.74 to 340.75 kB, median **340.75** (`MEASURED` in `autobuild/steps/tui02-checks.mjs`; its `kpi.json` says 348.26 kB). The joined tree: 340.84 to 340.85 kB in the worktree, 340.82 kB in the main tree with what was added after. The numbers of the table in `TUI02-DESIGN.md`, section 3, still count from 340.62; the check counts from the new reading.
