# TVSPS01 · Measure `pnpm verify` per phase and per file; the test-count baseline and its compare tool

## Outcome

Later steps repair what this step shows to be slow, so the numbers must be right and
attributable. `pnpm verify` takes about 1,310 s on 4 CPUs (T07D, 14 December 2026) against the
1,000 s limit; at planning vitest alone took 1,082 s (900 files, 32,360 tests, 30 skipped) and the
licence check 115 s. After this step (QVSP.1 of `autobuild/SPEC.md`; no test, check or product
code changes, QVSP.5): `autobuild/reports/TVSPS01.md` holds per-phase and per-file times (3 runs),
GitHub's verify job and the ranked causes; `tools/test/count.mjs`, the guard of QVSP.4 in every
later step, proves from vitest JSON reports that no baseline test was lost, renamed, newly skipped
or failed; `tools/test/count-baseline.json` is the baseline, taken on this tree.

### 1. The count tool (`tools/test/count.mjs`, plain Node, no dependency)

Input: vitest JSON reports (`testResults[]` with `name` = absolute path, `status`, `startTime`,
`endTime`, `assertionResults[]` with `ancestorTitles`, `title`, `status` in `passed`, `failed`,
`pending`, `skipped`, `todo`, and `duration`). Arguments are files or directories (each `*.json`
directly inside). A test's **name** is `[...ancestorTitles, title].join(' > ')`; names repeat, so
they are counted as a multiset per file. Paths are stored relative to the repository root.

- `--write <baseline> <reports…> [--rerun <report>]` writes `{ taken, commit (short HEAD),
  sources: [<report paths as given>], rerun: <path or null>, rerunFiles: [...], files: { <path>:
  { tests, skipped, names: { <name>: [count, skippedCount] } } }, tests, skipped }`. `skipped`
  counts `pending`, `skipped`, `todo`. It refuses (exit 1) a failed test or file, or one file in two
  reports. With `--rerun`, exactly the files that failed in the main reports are taken from the
  rerun report instead (and no other file); each must pass there.
- `--show <baseline>` prints files, tests, skipped; exit 1 if unreadable.
- `--compare <baseline> <reports…> [--rerun <report>] [--moves <json>]` exits 1, naming file and
  test, when a report has a failed test or file (after `--rerun` as above), no report was given
  or found, two reports name one file, a baseline file is missing, or a baseline name has fewer
  occurrences or more skipped occurrences than in the baseline. `--moves` lists explicit moves
  and renames: `{ "files": { "<old>": ["<new>", …] }, "tests": [{ "file", "from", "to" }] }`; a
  moved file's names are looked up in its new files, a renamed test under its new name. Success
  prints `count: <f> files, <t> tests (<s> skipped); baseline <f> files, <t> tests (<s> skipped);
  added <n> tests in <m> files`, then each added test and each applied move.
- `--slowest <n> <reports…>` prints the `n` slowest files (`endTime - startTime`) with project,
  seconds, tests and share of the summed file time, then the `n` slowest tests (`duration`).

`tools/test/count.test.ts` (fixtures written to a temp dir, small and fast): a clean compare
passes; a removed test, a removed file, a renamed test, a newly skipped test, a failed test or
file, no report and a duplicate file each fail naming it; an added file and an added test pass
and are listed; a moved file and a renamed test pass only when `--moves` lists them; `--rerun`
replaces only the failed files and is refused for any other file; `--write` refuses a failure.

### 2. The measurement (3 runs on this machine, nothing else running)

First `pg_ctlcluster 16 main start`, `pnpm db:setup`. Before each run note the tenants of
`erp_test` by status and `pg_database_size('erp_test')` (as the local superuser, `runuser -u
postgres -- psql -d erp_test -Atc …`): the global setup deletes closed test tenants for up to
55 s (`SETUP_DELETE` in `tools/db/global-setup.mjs`), so both matter.

Run each phase as `tools/verify.mjs` does, one after another, timed with
`/usr/bin/time -f '%e %U %S'` (wall, user and system CPU seconds): `node tools/db/ensure.mjs`;
`pnpm typecheck` (and once `pnpm typecheck --force`, the cold reading); `pnpm lint`; each entry
of `tools/checks/index.json` as `tools/checks/run.mjs` runs it (`check` is their sum); the tests
as `pnpm exec vitest run --reporter=default --reporter=json --outputFile.json=.tmp/tvsp/base-<run>.json`.
From the test output take the global setup's time (start to the first file result), the summary
line (`Duration … (tests %, import %, …)`) and the wall time; per project the summed file times
from the JSON. During one run record `uptime`, a minute of `vmstat 5` and the wait events and
peak connection count of `pg_stat_activity`. Once each: `pnpm test:split`, `pnpm test:legacy`,
`pnpm check:selftest` (timed, against the limits in `tools/accept/suites.json`); one whole timed
`pnpm verify`; and one whole `pnpm verify` on a cleaned database (drop `erp_test` as the local
superuser, `pnpm db:setup`, `pnpm db:migrate --target test`). A run takes about 20 minutes: write
one background script that runs everything in order into `.tmp/tvsp/run-<n>.log`, and wait with
blocking waits of at most 4.5 minutes each (or read the log once at the end), never short polls.

### 3. GitHub

`gh api` (REST only): the last three completed `ci` runs on `main`
(`repos/Abdes77/System_infra/actions/runs?branch=main&status=completed&per_page=5`), job `verify`
(`…/runs/<id>/jobs`, step `Verify`) and its log (`…/actions/jobs/<job id>/logs`, phases by the
`verify: <label>` lines); an unreadable run is reported with the reason. The pull request of the
track is compared against this reading.

### 4. The baseline

From the latest of the three runs with no failure:
`node tools/test/count.mjs --write tools/test/count-baseline.json .tmp/tvsp/base-<run>.json`. If
every run had a failure, run the suite once more with nothing else running; if that fails too,
run only the failed files alone into `.tmp/tvsp/rerun.json` and write with `--rerun` it. Name
every failure seen under `Named tests:`. Keep the source reports under `.tmp/tvsp/` (the gate's
mutation check reads them through `sources`). The tree already holds `tools/test/count.test.ts`,
so `Count:` also gives main's count before this step.

## Read

- `autobuild/SPEC.md`; `autobuild/FINDINGS.md` (lines of 10 and 14 December 2026); `tools/verify.mjs`,
  `tools/checks/run.mjs`, `index.json`, `vitest.config.ts`, `tools/db/global-setup.mjs`,
  `package.json` (scripts), `docs/KPI_LOG.md` (first 10 lines)

## Owns

- `tools/test/count.mjs`, `count.test.ts`, `count-baseline.json`; `docs/KPI_LOG.md`: a new last section `## Track TVSP` with the table's five columns (Date,
  Step, KPI, Reading, Note), rows `KVSP1` (one per run: phase sum; the whole verify; the clean
  database run) and `KVSP2` (the baseline count)

## Do not change

Everything else; the paths under `protect` for this step in `autobuild/plan.json` include
`packages/`, `apps/`, `tools/verify.mjs`, `tools/checks/`, `tools/db/`, `vitest.config.ts`,
`package.json`, `.github/`, `autobuild/checks/` (the planner's checks).

## Interfaces

- Provides `count.mjs --compare` (every later step's check, on shard reports or `.tmp/verify`),
  `--slowest`, `--moves`. Builder rule 14 of `autobuild/RULES.md`: the tool reads vitest's own
  JSON output; say in the report what you looked for.

## Done when

- Verify is not this step's gate (it exceeds 1,000 s); you time it as part of the measurement.
- `pnpm exec vitest run tools/test/count.test.ts`, `pnpm typecheck`, `pnpm lint`, `pnpm check` pass.
- `node tools/test/count.mjs --show tools/test/count-baseline.json` exits 0; the baseline has at
  least 850 files and 32,000 tests, `tests` is the sum of the files and of each file's names,
  keys are repository-relative `*.test.ts(x)` paths, `commit` and `sources` are set.
- `node autobuild/checks/count-mutations.mjs` passes: the baseline compared with its own sources
  passes; one test removed, one marked skipped, one file removed, one test renamed each fail.
- The report has lines starting exactly so (seconds as plain numbers, runs separated by `, `,
  a note after ` | `): `Machine:`; `Database:` (tenants by status and size before each run);
  `Phase ensure:`, `Phase typecheck:`, `Phase lint:`, `Phase check:`, `Phase check:licences:`,
  `Phase check:selftest:`, `Phase check:deploy-build:`, `Phase test:`, `Phase test:setup:`,
  `Phase test node:`, `Phase test browser:` (3 readings each, note `| cpu <user+sys>, …`),
  `Phase typecheck (cold):`, `Phase test:split:`, `Phase test:legacy:`, `Phase verify (whole):`,
  `Phase verify (clean database):` (1 or more); `Limits:` (test:split, test:legacy,
  check:selftest, verify against their limits); `Slowest files:` then the table
  `| # | file | project | seconds | tests | share |` with 20 rows, then the 20 slowest tests;
  `Named tests:` the two TVSPS02 tests' durations per run and every failure seen; `GitHub:`;
  `Count:`; `Causes:` ranked, with seconds and the step for each (TVSPS02 the two 5 s tests,
  TVSPS03 phases and licence check, TVSPS04 vitest work and setup, TVSPS05 slowest files).
- `node tools/checks/kpi-log.mjs KVSP1` and `… KVSP2` exit 0.

Review focus (for the reviewer): the compare semantics against this brief (names as multisets,
skipped per name, moves and renames only when listed, `--rerun` only for failed files, nothing
lets a lost or skipped test pass); run the mutation check.

## Out of scope

- Any speed-up (TVSPS02 to TVSPS05); any change to a test, a check, verify, vitest, CI or limits.
