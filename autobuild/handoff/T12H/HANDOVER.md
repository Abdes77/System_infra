# Hand-over of track T12H (30 December 2026, 17:40 UTC)

Stopped by board order 1206 (chain A, 80 percent rule), released to the chains that build on. Branch `claude/final-build-t12h-a`, draft pull request 281
(replaces 221). No check-in, no agent and no local run is left. 15 of 33 steps are done; the run is paused.

## State

| Steps | State |
| --- | --- |
| T12HS01 to T12HS05 | closed (table in `autobuild/GITHUB_VERIFY.md`; the last on 7da1b0e6f, GitHub run 52696457957) |
| T12HS06, T12HS07a, T12HS07b, T12HS08a | built, reviewed, gates passed; **full run owed**, see below |
| T12HS08b | **unfinished and unreviewed:** e1872c0eaf, a wip commit without a report |
| T12HS08c to T12HS19 | open; T12HS08c and T12HS08d are new (advertising money, came with main) |

- **The full run of the four steps:** GitHub run 52799384703 on `5b2fae51efff748a887ce5de48a843ac5cba907c` (holds main 44b7b2e62). First attempt: everything green but one test
  of `tests (2)`, `apps/client/test/billing-change.test.tsx`, "checkout from the cards refused with plan_not_available" (the alert was still there after typing); the client code is
  byte for byte main's. Its one allowed re-run was under way at the stop: `gh api repos/abdes77/system_infra/actions/runs/52799384703 --jq '[.status,.conclusion,.run_attempt]'`.
  Conclusion `success`: add four lines to `autobuild/GITHUB_VERIFY.md` (steps T12HS06, T12HS07a, T12HS07b, T12HS08a; that commit; run id; `success | yes`; base
  `44b7b2e62c` in full). Red again: it closes nothing; find the cause, a new run on the next head.
- **Main:** 44b7b2e62 is merged, joined and reviewed (`autobuild/reports/T12HmergeMain7.md`, `.review.md`); 7,475 tests around the join were green here. Main 4695771d6c (bundle 17) is not merged.

## Next commands

1. On a copy of the branch: write the copy's name into `"branch"` and your session's link into `"commit_trailer"` of `autobuild/plan.json`; commit.
2. `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate` and `--target test`, `--target split`.
3. `node autobuild/ab.mjs takeover --lean`, own check-in and `watchdog <id>`, `resume`, `next`: T12HS08b, attempt 1 again; its brief names the wip commit. Its gate asks for T12HS06's line.

## Traps

- **Main only between two steps** until the repaired `autobuild/ab.mjs` is named on the board (1199, 1203). Git follows main's moves as renames: after each merge our
  `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are there and `git diff --no-renames --stat <merged main> -- autobuild/archive` prints nothing.
- **The plan and the briefs** change only while the run is paused and nothing is issued (`pause` before the gate of a review), then `replan`, `resume`, `next`. Else the guard takes the change for the agent's.
- **Never run a test from a second worktree:** its migrations stay in the shared test databases. Repair, with no test running: drop `erp_test`, `erp_multi_*`, `erp_moved_*`, then `pnpm db:setup`, `pnpm db:migrate --target test`.
- A worktree for a full run stands where the user `postgres` can enter (not the scratchpad). A push without `[skip ci]` in its newest commit starts a GitHub run (order 1031).
- `T12HS07a` and `T12HS07b` were rescued once by a corrected plan; their two stashes and `autobuild/failed/*.patch` are spent.

## Open findings

- **Fable reviews owed:** `autobuild/FABLE_OWED.md`, lines "T12H merge of main 5067f0a71" and "13d894911". The reviews of the later merges (e7da8fba17, 5656e4d24, 44b7b2e62) also ran on Opus and touch tenant isolation: owed too.
- `packages/server-admin/test/lifecycle/stack.slow.test.ts`: 8 of 14 cases red since main's refunds (not in `pnpm verify`); T12HS17 repairs it.
- For the keeper, not in `FINDINGS.md` yet: `billing-change.test.tsx` (above); `packages/server-admin/test/fleet/asleep.test.ts` red once in a large run of T12HS07b, green after, cause not proven.
- T12H-F2 (`startFundsPort` in the staff worker): T12HS08c repairs it. T12HS19 renumbers F1 and F2 to F7 and F8.
- Never tried: the hosted staff API's call of its own cron route between two real functions (T12HS07a); T12HS19 puts it on the list for the first release.
