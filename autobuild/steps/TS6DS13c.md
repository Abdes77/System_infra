# TS6DS13c · The track's own acceptance suites, outside the full run

Group 2.

## Outcome

The suites of this track stand OUTSIDE the acceptance run (order 764, 25 December 2026: the acceptance core is full; no track adds a
suite to it, no cap is raised, no existing timeout is changed until the owner answers the budget question). They get one
command and a reading of their own (Q30.63, Q30.64), and the closing report names them "not in the acceptance run yet".

- `pnpm accept:moves [--only <ids>]` (`tools/accept/moves.mjs`, plain Node, built on the exported parts of `tools/accept/run.mjs` where
  it exports them): runs the three suites one after the other (they share one database), each with a `timeout` of at least
  1.5 times its measured wall time, exits non-zero when one fails or is cut off, and writes `docs/acceptance/moves.json`
  with the entry shape of `docs/acceptance/suites.json` (`id`, `result`, `at`, seconds, passed tests):
  - `copy`: `pnpm test packages/db/test/copy tools/db/test/move.test.ts` (step TS6DS08b)
  - `hosting-move`: `pnpm test packages/server/test/hosting packages/server/test/isolation/hosting-move.test.ts
    packages/server-admin/test/moves.test.ts packages/server-admin/test/databases
    packages/server-admin/test/lifecycle/beside-move.test.ts packages/jobs/test/moving.test.ts` (step TS6DS12)
  - `move-kpi`: `pnpm kpi:move --gate --records 100000` (step TS6DS13a). The full size runs once more in the
    track's own acceptance (TS6DS15), not in the suites. After a suite run that wrote the smaller reading, put
    `autobuild/kpi.json` back to the full one (`git checkout -- autobuild/kpi.json`).
- `tools/accept/suites.json` and `docs/acceptance/suites.json` stay as they are.
- **The tight copy tests, before anything is measured.** The cases of `packages/db/test/copy` that go over every table
  grow with each table another track adds: "copies a tenant while it writes; both sides are equal in the end"
  (`runner.test.ts`) took 4,373 ms of its 5,000 in a full run, others were near 3.8 s, and main has since brought 22
  tables more. The merge moved the set-up of such cases in `runner` and `clean` into `beforeEach`: that stays, but its
  time counts as the case's (measure it, the report of vitest does not name it). Split each case that so took over 3 s
  in a full verify (`.tmp/verify/vitest.json`) into cases over slices of the tables, as `SLICES` in
  `packages/server/test/isolation/hosting.test.ts` and the shares of `bulk.test.ts` do: the slices together are checked
  to be the whole list, every assertion stays, no limit is raised and no more work moves into a hook to hide its time.
- One line in `docs/DECISIONS.md`: the suites, their command, why they are outside the run, what the owner's answer decides.
- **From TS6DS08b and its review** (autobuild/reports/TS6DS08b.md, .review.md). The two tight cases of `tools/db/test/move.test.ts` ("keeps both windows" and the rounds of a `ready` move)
  are split already, each into two, with every assertion: keep them so. Only `packages/db/test/copy` is left to split.

## Read

- `tools/accept/run.mjs` lines 1 to 40, `tools/accept/suites.json`, `tools/accept/test/accept.test.ts` (the
  caps); `docs/acceptance/suites.json` (the seconds last measured)
- `packages/db/test/copy/{runner,bulk}.test.ts`, `kit.ts`; the slices of `packages/server/test/isolation/hosting.test.ts`

## Owns

- `packages/db/test/copy/*.test.ts` and `kit.ts` (the split only); `tools/accept/moves.mjs`
  and its test in `tools/accept/test/`, `docs/acceptance/moves.json` (written by the command only), `package.json` (the one
  script), `docs/DECISIONS.md` (lines at the end)

## Done when

- `pnpm accept:moves` exited 0 (the gate reads the entries it recorded); its test shows that a red, a cut off and a missing
  suite each give a non-zero exit and never `pass`
- `pnpm test tools/accept` passes unchanged: `git diff` shows no change of `tools/accept/suites.json`
- `pnpm test packages/db/test/copy` passes; the report names each split case with its time before and after, in a full
  verify at most 4 s each, its own `beforeEach` counted, and shows that no assertion and no table was lost
- the report has a table: suite, measured seconds, timeout, factor; every factor at least 1.5
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Making another suite faster; changing what a suite runs; the engine (`packages/db/src/copy`).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records'` of `defineJob` (check `job-account`).
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full verify, **in parts**: as one command it needs more than the 7,200 s a command may run here (29
  December 2026). The parts are `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `--only test --shard
  <n>/8` for n = 1 to 8, as on GitHub: the shards one after the other in the background, at most four in one command, each with its
  own log and exit code; the three static parts at the same time as the first shards. All eleven exit 0 on the same tree, or the
  verify has not passed; any change afterwards starts it over. Report each part with its exit code and time. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full verify in parts, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24), as configured pages made of blocks (`autobuild/RULES.md`, rule 17).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
