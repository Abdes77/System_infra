# TS6DS13c · The track's acceptance suites, inside the time budget

Group 2.

## Outcome

`tools/accept/suites.json` runs what this track must keep true, and the totals stay within their caps (Q30.63,
Q30.64).

- Three entries, each with `step` and a `timeout` of at least 1.5 times its measured wall time:
  - `copy`: `pnpm test packages/db/test/copy tools/db/test/move.test.ts` (step TS6DS08b)
  - `hosting-move`: `pnpm test packages/server/test/hosting packages/server/test/isolation/hosting-move.test.ts
    packages/server-admin/test/moves.test.ts packages/server-admin/test/databases
    packages/server-admin/test/lifecycle/beside-move.test.ts packages/jobs/test/moving.test.ts` (step TS6DS12)
  - `move-kpi`: `pnpm kpi:move --gate --records 100000` (step TS6DS13a). The full size runs once more in the
    track's own acceptance (TS6DS15), not in the suites. After a suite run that wrote the smaller reading, put
    `autobuild/kpi.json` back to the full one (`git checkout -- autobuild/kpi.json`).
- **Room**: after the merge of 23 December 2026 the core suites add up to 12,585 s of 12,600 and all of them to
  16,195 of 16,200, so nearly all the room these entries need must be freed here. The caps are never raised, no suite is dropped and no
  `minPassed` changes. Lower the timeouts of suites that run far under theirs: run each such suite, keep each
  new timeout at least 1.5 times its measured time, start with the `S09x:check` entries, and never lower
  `verify` or `test:e2e`.
- One line in `docs/DECISIONS.md` per lowered timeout: old, measured, new.

## Read

- `tools/accept/run.mjs` lines 1 to 40, `tools/accept/suites.json`, `tools/accept/test/accept.test.ts` (the
  caps); `docs/acceptance/suites.json` (the seconds last measured)

## Owns

- `tools/accept/suites.json`, `docs/acceptance/suites.json` (written by the command only), `docs/DECISIONS.md`
  (lines at the end)

## Done when

- `pnpm accept:run --only copy,hosting-move,move-kpi --strict` exited 0 (the gate reads the entries it recorded)
- `pnpm test tools/accept` passes unchanged: both totals within their caps
- the report has a table: suite, old timeout, measured seconds, new timeout, factor; every factor at least 1.5
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Making a suite faster; changing what a suite runs.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (1,450 to 2,000 s), in the background with a timeout
  of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed,
  run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and
  below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there.
  If tests fail that this change cannot touch, run it once more and put both runs and the tests under
  `Findings:`; red twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
