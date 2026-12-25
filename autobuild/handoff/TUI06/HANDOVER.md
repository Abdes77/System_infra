# TUI06: hand-over (delete this folder at the last merge of main)

**Chain E holds the track since 25 December 2026** (orders 808 and 840), on `claude/final-build-tui06-e`; push nowhere else. The whole list below is run and green on the tree with main 8a8fd3a7b (`RESULTS.md`). What is left: the review of TUI06S07 on the strongest model (`autobuild/FABLE_OWED.md`), "ready" to the chain session, and one last merge of main when the chain session says "at the head" (`autobuild/COORDINATION.md`, section 3). `frozen.mjs --reviewed` needs the whole git history: `git fetch --unshallow` in a fresh container.

Written 25 December 2026, 07:45 UTC. Branch `claude/final-build-tui06`, merge head `4221a9a81` (parents: the track, main `8a8fd3a7b`; merge base `f4948a84c`). Later commits: `git log`.

**All 22 steps are closed and reviewed; the run is archived** in `autobuild/archive/TUI06/`. `ab.mjs finish` has run; `FINDINGS.md`, `UI_DEFERRED.md` (14 rows), `FABLE_OWED.md` and `docs/OPEN_QUESTIONS.md` (CTUI06-1) hold the track's lines.

## Figures before this merge (main f4948a84c merged)

- `pnpm verify` exit 0 in 2,943.3 s: 111,457 passed, 63 skipped, 0 failed.
- K1: 0 leaks in 3,831 cases, 329 s of 240, NOT MET ON TIME. K2: 23,830 of 23,830, 107 s of 100, NOT MET ON TIME. (Order 327: K1 and K2 only.)
- K6 97.3 ms, 321.21 kB. `test:a11y` 369.3 s, passed. `test:e2e` whole: 213 of 213, 0 flaky, 2,149.5 s of 2,400.

## The merge of main 8a8fd3a7b

- 20 files in conflict, joined by script; a comparison of both sides' lines found none lost. `autobuild/kpi.json` and `docs/acceptance/suites.json` are main's, `minPassed` of `test:e2e` in `tools/accept/suites.json` is our 213 (main: 199).
- After it: typecheck, lint, check, `frozen --reviewed`, `e2e-gate --reviewed`, `owner-docs`, `findings --schema` exit 0. `node tools/checks/report.mjs --extras` is RED until the first `kpi:k1` and `kpi:k2` rows of `docs/BUILD_REPORT.md` agree with the new `suites.json`.
- `pnpm test apps/client/test packages/i18n packages/blocks/test tools/ai tools/bundle packages/builder/test`: 2 failed of 2,583; the i18n order is repaired, the other is the next point.
- [x] REPAIRED (was red): `tools/bundle/test/blocks-side-effects.test.ts` ("no module does anything"). Cause: main's inbox blocks bring three `memo(...)` constants and three module-level `let` in `packages/blocks/src/inbox/{opened.ts,times.tsx}` and `src/blocks/inboxConversation/{reply-context.ts,DaySeparator.tsx,MessageItem.tsx}`. If they do nothing on import, name exactly them in the test's lists (never `let` in general); a planted effect must still turn it red.
- [x] Independent reading of the merge: SOUND after small repairs (408 files, 7,522 tests passed; typecheck, lint, check exit 0): `autobuild/archive/TUI06/reports/TUI06MERGE.review.md`.
- [x] SIZE, NOT MET: the first load is 325.56 kB gzip (was 326.87 right after the merge); the track's own limit is main + 1 kB = 324.35, so it is 1.21 kB over; the hard limit of 350 holds. What was tried and what is left: `autobuild/archive/TUI06/reports/TUI06SIZE.md`. No limit is raised. The ready message says "over the track's own size limit by 1.21 kB".

## Still to run on the merged tree, in this order; tick and push each

A script of the track session runs this list by itself from 08:20 UTC, 25 December, and pushes each result to `RESULTS.md` beside this file. A line missing there was not run or not ended: run it. A red line is red: look at it.

Before: `pg_ctlcluster 16 main start`; drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate`. One heavy command at a time.

- [x] `pnpm verify` (about 50 minutes): exit 0, `RESULTS.md`
- [x] `pnpm accept:run --only test:e2e --strict`: 216 passed, 2,179.7 s of 2,400 (chain C's script, commit 71918d492)
- [x] `pnpm accept:run --only test:a11y --strict`
- [x] `pnpm kpi:k1 --gate` and [x] `pnpm kpi:k2 --gate`: exit 0, 0 leaks, every case; over 240 s or 100 s is written as "not met on time"
- [x] `pnpm accept:run --only kpi:k6 --strict` (expect 325.56 kB, see SIZE above)
- [x] `node tools/accept/run.mjs --floor --raise && node tools/accept/run.mjs --floor`
- [x] `node tools/checks/report.mjs --extras` after the rows of `docs/BUILD_REPORT.md` are corrected; `docs/BUILD_REPORT.md`, "Final build, track TUI06", gets the new figures

## Then

Ready on the branch, no pull request: say READY on the board, chain c, and a keeper brings it through the lane. `Deploy: nothing` (no migration, no variable, no new feature key). `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive' ':!autobuild/specs/TUI06'` prints nothing.

Say with it: the three settings pages open by address only until `registerShellEntries` is in main (the entries: `autobuild/archive/TUI06/reports/TUI06S15b.md`); connecting an outside account was tried against a stand-in only; the findings TUI06-close-1 to 11 in `autobuild/FINDINGS.md`.
