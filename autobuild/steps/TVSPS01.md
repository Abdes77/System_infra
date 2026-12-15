# TVSPS01 · Measure `pnpm verify` per phase and per file; the test-count baseline and its compare tool

## Outcome

Every later step repairs what this step shows to be slow, so the numbers must be right and
attributable. A full `pnpm verify` takes about 1,310 s on a 4-CPU container (T07D, 14 December
2026) against the 1,000 s acceptance limit; it was 680 s on 12 December (580 s of vitest,
"tests 75 %, import 22 %"). After this step (QVSP.1 of `autobuild/SPEC.md`):

1. `autobuild/reports/TVSPS01.md` holds per-phase and per-file wall times of `pnpm verify` on this
   machine, 3 runs, main's GitHub verify job, and the causes ranked for TVSPS02 to TVSPS05.
2. `tools/test/count.mjs` exists: the guard of QVSP.4 in every later step, proving from vitest
   JSON reports that no test of the baseline was lost, newly skipped or failed.
3. `tools/test/count-baseline.json` is the baseline, taken by this step on this tree.

No test, check or product code changes (QVSP.5).

### 1. The count tool (`tools/test/count.mjs`, plain Node, no dependency)

Input: vitest JSON reports (`--reporter=json`: `testResults[]` with `name` = absolute file path,
`status`, `startTime`, `endTime`, and `assertionResults[]` with `status` in `passed`, `failed`,
`pending`, `skipped`, `todo` and `duration`). Arguments are files or directories (every `*.json`
directly inside). Paths are stored relative to the repository root.

- `--write <baseline> <reports…>` writes `{ "taken", "commit" (short HEAD), "files": { "<path>":
  { "tests", "skipped" } }, "tests", "skipped" }`; `tests` counts every result of the file,
  `skipped` those `pending`, `skipped` or `todo`. Refuses (exit 1) a report with a failed test or
  file, or two reports naming the same file.
- `--show <baseline>` prints files, tests, skipped; exit 1 if unreadable.
- `--compare <baseline> <reports…> [--moves <json>]` exits 1, naming each problem, when a report
  has a failed test or file; no report was given or found; two reports name one file; a baseline
  file is missing; a file has fewer tests or more skipped tests than in the baseline. `--moves`
  (`{ "<old>": ["<new>", …] }`) compares an old file, which must then be absent, against the sum
  over its new files. Success prints `count: <f> files, <t> tests (<s> skipped); baseline <f>
  files, <t> tests (<s> skipped); added <n> tests in <m> files` and lists each grown or new file.
- `--slowest <n> <reports…>` prints the `n` slowest files (`endTime - startTime`) with project
  (`node`/`browser`, as `vitest.config.ts` assigns the path), seconds, tests and share of the
  summed file time, then the `n` slowest single tests (`duration`).

`tools/test/count.test.ts` (fixtures written to a temp dir in the test, kept small and fast): a
clean compare passes; a dropped test, a dropped file, a newly skipped test, a failed test, a
failed file, no reports and a duplicate file each fail with a message naming it; an added file
and an added test pass and are listed; a split file passes only with `--moves` and matching
sums; `--write` refuses a report with a failure.

### 2. The measurement (3 runs on this machine, nothing else running)

First `pg_ctlcluster 16 main start` and `pnpm db:setup`; note the tenants of `erp_test` before
each run (`runuser -u postgres -- psql -d erp_test -Atc "select status, count(*) from
platform.tenants group by 1"`): the setup deletes closed test tenants for up to 55 s
(`SETUP_DELETE` in `tools/db/global-setup.mjs`).

Run each phase as `tools/verify.mjs` does, one after another, timed (`date +%s.%N` around each):
`node tools/db/ensure.mjs`; `pnpm typecheck` (and once `pnpm typecheck --force`, the cold
reading); `pnpm lint`; each entry of `tools/checks/index.json` as `tools/checks/run.mjs` runs it
(`check` is their sum); the tests as `pnpm exec vitest run --reporter=default --reporter=json
--outputFile.json=.tmp/tvsp/base-<run>.json`. From the test output take the global setup's time
(start to the first file result), the summary line (`Duration … (tests %, import %, …)`) and the
wall time; per project, the summed file times from the JSON and once each project alone
(`--project node`, `--project browser`). Time one whole `pnpm verify` too, to confirm that the
phase sum matches it. A run takes about 20 minutes: run it in the background
(`> .tmp/tvsp/run-<n>.log 2>&1`) and wait with blocking waits of up to 9 minutes, never many
short polls. During the node project record `uptime` and a minute of `vmstat 5`, and once the
wait events of `pg_stat_activity`, to tell CPU from database waits.

### 3. GitHub

`gh api` (REST only): the last three completed `ci` runs on `main`
(`repos/Abdes77/System_infra/actions/runs?branch=main&status=completed&per_page=5`), their job
`verify` (`…/runs/<id>/jobs`: step `Verify` start and end) and its log (`…/actions/jobs/<job
id>/logs`: the `verify: <label>` lines mark the phases). A run or log that cannot be read is
reported with the reason; that is not a blocker.

### 4. The baseline

`node tools/test/count.mjs --write tools/test/count-baseline.json .tmp/tvsp/base-3.json` from the
last run. The tree already holds `tools/test/count.test.ts`, so the `Count:` line also gives
main's count before this step (the baseline minus that file's tests).

## Read

- `autobuild/SPEC.md`; `autobuild/FINDINGS.md` (the lines of 10 and 14 December 2026)
- `tools/verify.mjs`, `tools/checks/run.mjs`, `tools/checks/index.json`, `vitest.config.ts`,
  `tools/db/global-setup.mjs`, `package.json` (scripts)
- `docs/KPI_LOG.md` (first 10 lines: the columns)

## Owns

- `tools/test/count.mjs`, `tools/test/count.test.ts`, `tools/test/count-baseline.json`
- `docs/KPI_LOG.md`: a new last section `## Track TVSP` with the table's five columns (Date,
  Step, KPI, Reading, Note) and rows `KVSP1` (one per run: phase sum; and the whole verify) and
  `KVSP2` (the baseline count)
- `.tmp/tvsp/` (scratch, not committed)

## Do not change

Everything else; the paths under `protect` for this step in `autobuild/plan.json` include
`packages/`, `apps/`, `tools/verify.mjs`, `tools/checks/`, `tools/db/`, `vitest.config.ts`,
`turbo.json`, `package.json`, `.github/`. This step measures the code as it is.

## Interfaces

- Provides `node tools/test/count.mjs --compare tools/test/count-baseline.json <reports…>` (the
  check of TVSPS02 to TVSPS06) and `--slowest` (TVSPS03, TVSPS05). From TVSPS02 on, `pnpm verify`
  writes its vitest report(s) to `.tmp/verify/`, which the compare takes as a directory.
- Builder rule 14 of `autobuild/RULES.md`: the tool only reads vitest's own JSON reporter output;
  say in the report what you looked for.

## Done when

- The verify command is not this step's gate (it exceeds 1,000 s); you time it once as part of
  the measurement.
- `pnpm exec vitest run tools/test/count.test.ts`, `pnpm typecheck` and `pnpm lint` pass.
- `node tools/test/count.mjs --show tools/test/count-baseline.json` exits 0; the baseline has at
  least 850 files and 32,000 tests (planning read 900 files, 32,360 tests), `tests` is the sum of the files, every key is a
  repository-relative `*.test.ts(x)` path, `commit` is set.
- The report has lines starting exactly so (seconds as plain numbers, runs separated by `, `,
  a note after ` | `): `Machine:` (CPUs, memory, PostgreSQL, commit, tenants before each run);
  `Phase ensure:`, `Phase typecheck:`, `Phase lint:`, `Phase check:`, `Phase check:licences:`,
  `Phase check:selftest:`, `Phase check:deploy-build:`, `Phase test:`, `Phase test:setup:`,
  `Phase test node:`, `Phase test browser:` (3 readings each), `Phase typecheck (cold):` and
  `Phase verify (whole):` (1 or more); `Slowest files:` followed by the table
  `| # | file | project | seconds | tests | share |` with 20 rows, then the 20 slowest tests;
  `Named tests:` the durations of custom-domains-safety "email the admins…" and permissions
  service.test "nor through the union of several roles" in each run; `GitHub:` one line per run
  read or why not; `Count:` files, tests, skipped, main's count before this step; `Causes:` the
  ranked causes with the seconds each could save and the step that should take it (TVSPS02
  phases and licence check, TVSPS03 vitest work and shared setup, TVSPS04 the two named tests,
  TVSPS05 the slowest files).
- `node tools/checks/kpi-log.mjs KVSP1` and `… KVSP2` exit 0.

## Out of scope

- Any speed-up (TVSPS02 to TVSPS05); any change to a test, a check, `tools/verify.mjs`, the vitest
  configuration, the CI workflow or the acceptance limit in `tools/accept/suites.json`.
