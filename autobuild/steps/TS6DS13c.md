# TS6DS13c · The track's own acceptance suites, outside the full run

Group 2. **This step builds three briefs, one after the other** (order 1031: one review and one full verify, which takes over two hours
here): `autobuild/steps/TS6DS13a.md`, then `autobuild/steps/TS6DS13b.md`, then this one. Each brief holds in full, has an agent of its own
and a report of its own (`TS6DS13a.md`, `TS6DS13b.md`, `TS6DS13c.md`, each with `STATUS: DONE` as first line).

- **The agent of this brief** starts when both other reports are there, and builds this brief only. Are they not there: write
  `STATUS: BLOCKED` and that the coordinator has to start those agents first.
- **The coordinator** starts the agents of 13a and 13b itself, before the agent that `next` names. Right after each has reported and
  before the next begins it commits everything, once each: `TS6DS13c: 13a built`, then `TS6DS13c: 13b built`. The gate takes the time of
  these commits: the full reading is newer than the first, the suites ran after the second. Without them it takes the last commit of TS6DS12.
- **The reviewer** reads all three briefs, reports and diffs (`git diff <the last commit of TS6DS12>..HEAD`, main's merges aside) and
  writes one report, `TS6DS13c.review.md`. A change of the engine, or of what `pnpm kpi:move` measures, makes the full reading old: run
  it again (TS6DS13b, "For the reviewer"), then `pnpm accept:moves`.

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
  - `move-kpi`: `pnpm kpi:move --gate --records 100000` (brief TS6DS13a). The full size runs once more in the
    track's own acceptance (TS6DS15), not in the suites. The suite writes the smaller reading:
    copy `autobuild/kpi.json` to `.tmp/` before it and put that copy back after it, however it ended. The gate reads the full reading
    of TS6DS13b there.
- `tools/accept/suites.json` and `docs/acceptance/suites.json` stay as they are.
- **The tight copy tests: the split is done** (`autobuild/reports/TS6DS11a.md`, last section: `sharesOfTables` of `kit.ts` in `runner`,
  `clean` and `window`, `purge` and `switch` faster, and `tools/db/test/move.test.ts` split before that). Keep it. Main has since brought two
  tables and new test projects (`node-fresh`, `vitest.config.ts`): measure the cases that go over every table again before
  anything else, each with its own `beforeEach` counted (vitest's report does not name it). Split only a case that takes over
  3 s in a full verify, by `sharesOfTables`: the shares together are the whole list, every assertion stays, no limit is raised
  and no more work moves into a hook to hide its time. Over 2.5 s alone after the split: the copy beside writes, the cut copy and the
  online steps of `runner`, seven cases of `clean`.
- **Times in a full verify**: take them from the coordinator's last one (vitest's JSON report, `.tmp/verify/vitest.json`, which each shard writes
  anew); where it is not there, from `pnpm test packages/db/test/copy`, marked so, and the coordinator adds those of the verify of
  this step's tree to the table.
- One line in `docs/DECISIONS.md`: the suites, their command, why they are outside the run, what the owner's answer decides.

## Read

- `tools/accept/run.mjs` lines 1 to 40, `tools/accept/suites.json`, `tools/accept/test/accept.test.ts` (the
  caps); `docs/acceptance/suites.json` (the seconds last measured)
- `packages/db/test/copy/{runner,bulk}.test.ts`, `kit.ts`; the slices of `packages/server/test/isolation/hosting.test.ts`

## Owns

- `packages/db/test/copy/*.test.ts` and `kit.ts` (a further split only); `tools/accept/moves.mjs`
  and its test in `tools/accept/test/`, `docs/acceptance/moves.json` (written by the command only), `package.json` (the one
  script), `docs/DECISIONS.md` (lines at the end)

## Done when

- `pnpm accept:moves` exited 0 (the gate reads the entries it recorded); its test shows that a red, a cut off and a missing
  suite each give a non-zero exit and never `pass`
- `autobuild/kpi.json` still holds the full reading of TS6DS13b
- `pnpm test tools/accept` passes unchanged: `git diff` shows no change of `tools/accept/suites.json`
- `pnpm test packages/db/test/copy` passes; the report names each case over every table, split in TS6DS11a or here, with
  its time before and after, in a full verify at most 4 s each, its own `beforeEach` counted, and shows that no assertion and no
  table was lost
- the report has a table: suite, measured seconds, timeout, factor; every factor at least 1.5
- typecheck, lint and check pass, and the report has the line `Verify: exit 0` (added by the coordinator, for the three briefs)

## Out of scope

- For the agent of this brief: making another suite faster; changing what a suite runs; the engine (`packages/db/src/copy`, brief TS6DS13b).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records' | 'settles'` of `defineJob` (check `job-account`).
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
- **Builder**: after your last change run typecheck, lint, check and the step's own tests, each exit 0, and report each with its
  exit code. The full verify is NOT run or awaited by you: the coordinator runs it once on your final tree (all parts of
  `tools/verify.mjs` with the eight test shards here, or every job green on GitHub on the track's draft pull request) and adds the
  line `Verify: exit 0` to your report. So write `STATUS: DONE` with your own results, and never the line `Verify: exit 0`. No
  test, check, limit or timeout is loosened, skipped or retried to get there.
- **Builder and reviewer, before the report: the tests that hold reviewed lists** (exports, gates, texts, tables, checks). The full
  verify was once red for one of them after 50 minutes. `pnpm test packages/db/test/write-path packages/db/test/contract
  packages/server-admin/test/coverage.test.ts packages/i18n tools/checks tools/test` exits 0, in one run with the others of this kind
  that the step's files touch (here also `tools/accept`). A list
  takes a new entry only after it was read for what the list guards.
- Since TS6DS11b the independent review runs BEFORE the coordinator's full verify, which runs once, on the reviewed code.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** never runs or awaits a full verify. Who changed nothing outside `autobuild/` writes the line `No changes needed.`
  alone on its line, then what was checked. Who changed something runs typecheck, lint, check and the tests of what changed, and
  says that the coordinator runs the full verify and adds `Verify: exit 0`. The gate looks for one of the two lines.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24), as configured pages made of blocks (`autobuild/RULES.md`, rule 17).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
