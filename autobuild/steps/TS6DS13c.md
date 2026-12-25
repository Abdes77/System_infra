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
- **Room**: with main 60cd040ec merged the core suites add up to 12,594 s of 12,600 and all of them to 15,849 of
  16,200 (add them up again), so nearly all the room these entries need must be freed here. The caps are never raised,
  no suite is dropped and no `minPassed` changes. Lower the timeouts of suites that run far under theirs: run each
  such suite, keep each new timeout at least 1.5 times its measured time, and never lower `verify` or `test:e2e`. The
  `S09x` entries are `extras`: they count in the second total only, so the three entries' room under 12,600 comes from
  core suites (by the last recorded seconds about 950 s are above the factor of 1.5, `records:slow` and
  `workflow-engine` first).
- **The tight copy tests, before anything is measured.** The cases of `packages/db/test/copy` that go over every table
  grow with each table another track adds: "copies a tenant with rows in every table while it writes" (`runner.test.ts`)
  took 4,373 ms of its 5,000 in a full run and 2,843 alone, others are near 3.8 s. Split each case that took over 3 s in
  a full verify (`.tmp/verify/vitest.json`) into cases over slices of the tables, as `SLICES` in
  `packages/server/test/isolation/hosting.test.ts` and the shares of `bulk.test.ts` do: the slices together are checked
  to be the whole list, every assertion stays, no limit is raised and no work moves into a hook to hide its time.
- One line in `docs/DECISIONS.md` per lowered timeout: old, measured, new.

## Read

- `tools/accept/run.mjs` lines 1 to 40, `tools/accept/suites.json`, `tools/accept/test/accept.test.ts` (the
  caps); `docs/acceptance/suites.json` (the seconds last measured)
- `packages/db/test/copy/{runner,bulk}.test.ts`, `kit.ts`; the slices of `packages/server/test/isolation/hosting.test.ts`

## Owns

- `packages/db/test/copy/*.test.ts` and `kit.ts` (the split only); `tools/accept/suites.json`,
  `docs/acceptance/suites.json` (written by the command only), `docs/DECISIONS.md`
  (lines at the end)

## Done when

- `pnpm accept:run --only copy,hosting-move,move-kpi --strict` exited 0 (the gate reads the entries it recorded)
- `pnpm test tools/accept` passes unchanged: both totals within their caps
- `pnpm test packages/db/test/copy` passes; the report names each split case with its time before and after, in a full
  verify at most 4 s each, and shows that no assertion and no table was lost
- the report has a table: suite, old timeout, measured seconds, new timeout, factor; every factor at least 1.5
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Making another suite faster; changing what a suite runs; the engine (`packages/db/src/copy`).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay (`account: 'waits' | 'drops' | 'records'` of `defineJob`) if that field
  exists; if not, its report says the wanted value.
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/totals-tenant-parallel`, `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server-admin/test/plans/billing-policies`.
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (about 2,300 s since main was merged), in the background
  with a timeout of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
