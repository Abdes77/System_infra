# TVSP2S01 · Measure `pnpm verify` per phase and per file on a clean test database; a fresh test-count baseline

## Outcome

Later steps repair what this step shows to be slow, so the numbers must be right and attributable
(QVSP2.1 of `autobuild/SPEC.md`). Since track TVSP merged (17 December 2026: 898 s warm, 973 s
cold, 904 s warm with 3 test workers on 4 CPUs; GitHub 741.7 s) every merge added tests: the last
local reading is 967.4 s (`docs/acceptance/suites.json`, entry `verify`, 18 December: 960 files,
33,714 tests, vitest `Duration 965.58s (tests 79%, import 17%)`), and TEVL's close saw about 998 s,
against the 1,000 s limit. After this step `autobuild/reports/TVSP2S01.md` holds per-phase and
per-file times of three warm runs and one cold run, each on a clean test database, what grew since
TVSP, every test over 3.5 s, K1/K2 coverage, GitHub's verify jobs and the ranked causes; `tools/test/count-baseline.json` is a new
baseline taken on this tree (the old one is TVSP's, 901 files, and names a feature-keys test that
two tracks renamed since, so a compare against it fails); `docs/KPI_LOG.md` has a new last section
`## Track TVSP2`. No test, check, tool or product code changes.

**Method** (TVSPS01's, `autobuild/archive/TVSP/steps/TVSPS01.md` §2, adapted). `pg_ctlcluster 16
main start`, `pnpm db:setup`. Nothing else may run on the machine (`pgrep -af 'vitest|playwright|tsx'`
before each run). Write one background script `.tmp/tvsp2/s01-run.sh` that, for each run `<n>`:
1. `node autobuild/checks/clean-db.mjs >> .tmp/tvsp2/s01-verify-<n>.log 2>&1` (drops and rebuilds
   `erp_test`; it prints `clean-db: erp_test rebuilt …`, which the gate looks for before the run);
2. starts `vmstat -w 5 > .tmp/tvsp2/s01-vmstat-<n>.log` and notes the PostgreSQL postmaster's
   reaped-children CPU (`/proc/<pid>/stat` fields cutime+cstime) before and after;
3. `pnpm verify >> .tmp/tvsp2/s01-verify-<n>.log 2>&1`, timed;
4. copies `.tmp/verify/vitest.json` to `.tmp/tvsp2/s01-vitest-<n>.json`.

Runs 1 to 3 warm (run `pnpm typecheck` once beforehand so turbo's cache is filled), then run
`cold`: the same with `TURBO_FORCE=true` (log `.tmp/tvsp2/s01-verify-cold.log`). If a run fails,
note the failure under `Named tests:`, cite its log in a line `Full run <n>, failed: <why> | log
.tmp/tvsp2/s01-verify-<n>.log` and run once more: at most 7 whole runs in all (every
`.tmp/tvsp2/s01-verify-*.log` is cited by one line; the gate checks it). Then once each, timed, on
a clean database: `TURBO_FORCE=true pnpm typecheck`; `pnpm test:split --reporter=default
--reporter=json --outputFile.json=.tmp/tvsp2/s01-split.json`; `pnpm test:legacy --reporter=default
--reporter=json --outputFile.json=.tmp/tvsp2/s01-legacy.json`; `pnpm check:selftest`; and
`pnpm kpi:k1` and `pnpm kpi:k2`, whose summary lines (`K1: 0 leaks (…)`, `K2: 100% (…)`) go as
printed into the line `K coverage: <K1 line> | <K2 line>` (later steps' `sensitive-k.mjs` refuses
any drop below them). A verify run takes about 17 minutes: wait with blocking
waits of at most 4.5 minutes, or read the logs once at the end; never short polls.

**What to read from the runs.** The phase lines `verify: <label> ok in <s> s` and the global setup's
`global setup: ok in <s> s` from each log; vitest's summary split; per run the CPU idle % of the
test phase (vmstat `id`, averaged), user+sys and PostgreSQL CPU seconds, and worker occupancy
(summed file time ÷ (3 workers × test-phase wall)); `node tools/test/count.mjs --slowest 30
.tmp/tvsp2/s01-vitest-3.json` (30 slowest files and the slowest tests); summed file time per
project (`node`, `node-isolated`, `node-alone`, `browser`: the lists of `vitest.config.ts`,
e.g. through `pnpm exec tsx` importing `nodeIsolationReasons` and `ALONE_FILES`); the share spent
importing (vitest's `import %`) and how many files pay a fresh module context.

**What grew since TVSP.** Before writing the new baseline, copy the old one to
`.tmp/tvsp2/tvsp-baseline.json` and run `node tools/test/count.mjs --compare
.tmp/tvsp2/tvsp-baseline.json .tmp/tvsp2/s01-vitest-3.json` (it lists every added test; it exits 1
on the renamed feature-keys test, which is expected: say so). Sum the times of the files added
since TVSP; compare the slowest files with TVSPS01's table (`autobuild/archive/TVSP/reports/TVSPS01.md`)
and TVSPS05a's repairs, and the phase times with the TVSP rows of `docs/KPI_LOG.md`.

**The three tests seen failing on GitHub** (`autobuild/FINDINGS.md`, last lines): their durations
per run (from the JSON), and their GitHub failures read with `gh api` (REST only): implies at
run 50158988632 (head 415a763); tenant-restore cli at the pull request 57 head c1767744
(`repos/Abdes77/System_infra/commits/c1767744/check-runs`); request-path on 12 December (TRST1).
**GitHub:** the last three completed `ci` runs on `main`
(`repos/Abdes77/System_infra/actions/runs?branch=main&status=completed&per_page=5`), job `verify`,
per phase from the `verify: <label>` lines of `actions/jobs/<id>/logs`.

**The baseline.** From the latest passing warm run:
`node tools/test/count.mjs --write tools/test/count-baseline.json .tmp/tvsp2/s01-vitest-<n>.json`
(with `--rerun` only as TVSPS01 describes). Keep the source reports under `.tmp/tvsp2/`.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). A cause found in
a guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

## Read

- `autobuild/SPEC.md`; `autobuild/archive/TVSP/reports/TVSPS01.md` (the model of this report);
  `autobuild/archive/TVSP/reports/TVSPS05a.md` (sections "Repairs" and "Isolation")
- `docs/KPI_LOG.md` (section `## Track TVSP`); `docs/DECISIONS.md` (the two "TVSP close" lines)
- `tools/verify.mjs`, `vitest.config.ts` (header comments, `workersFor`, `ALONE_FILES`), the
  header of `tools/test/count.mjs`, `autobuild/checks/s01-report.mjs` (the lines the gate checks)

## Owns

- `tools/test/count-baseline.json` (rewritten by `count.mjs --write`), `autobuild/reports/TVSP2S01.md`
- `docs/KPI_LOG.md`: a new last section `## Track TVSP2` (one line saying what it holds, then the
  table header `| Date | Step | KPI | Reading | Note |`), with four `KVSP1` rows of step `TVSP2S01`
  (the three warm runs and the cold one: seconds, phases, CPU idle, database state) and one `KVSP2`
  row (the new baseline: files, tests, skipped, commit)
- `docs/DECISIONS.md`: `- TVSP2S01: …` lines at the end, only for a deviation

## Do not change

Everything else: the paths under `protect` for this step in `autobuild/plan.json` (all code,
`tools/`, `vitest.config.ts`, `package.json`, frozen contracts, `.github/`, `autobuild/checks/`).

## Interfaces

- Provides the baseline every later step compares against (`count.mjs --compare
  tools/test/count-baseline.json …`), the `K coverage:` line, the tests over 3.5 s and the `Causes:`
  the later briefs start from. Builder rule 14
  of `autobuild/RULES.md` does not apply: nothing generic is built.

## Done when

- Verify is not this step's gate; you time it as the measurement.
- `node autobuild/checks/s01-report.mjs` passes. The report has: `Machine:`; `Database:`; exactly
  three `Verify run <n>: <s> s | log .tmp/tvsp2/s01-verify-<n>.log | tenants <t> | db <mb> MB | cpu idle <p>%`
  lines (the warm runs); `Phase ensure:`, `Phase typecheck:`, `Phase lint:`, `Phase check:`,
  `Phase test:`, `Phase test:setup:` with the three runs' readings in that order and a note after
  ` | `; `Phase verify (cold): <s> | log .tmp/tvsp2/s01-verify-cold.log | …`; `Phase typecheck (cold):`,
  `Phase test:split:`, `Phase test:legacy:`, `Phase check:selftest:`; `CPU:`; `K coverage:`;
  `Limits:` (test:split, test:legacy, check:selftest and verify against their limits), followed by
  one line per test of 3.5 s or more in any warm run's JSON, `s01-split.json` or `s01-legacy.json`:
  `- <file> > <test>: <s> s (<run>)` (the gate checks every such file is named); `Slowest files:` then a 30-row table
  `| # | file | project | seconds | tests | share |`; `Slowest tests:` then a 20-row table
  `| # | file | test | seconds | status |`; `Grown since TVSP:`; `Named tests:`; `GitHub:`;
  `Count:`; `Causes:` (ranked, with seconds and the step for each: TVSP2S03 the GitHub flakes,
  TVSP2S05 the slowest files (files with a test over 3.5 s first), TVSP2S06 scheduling and setup,
  TVSP2S07 the rest); every whole-run log cited by one line;
  `For the chain session:` (timings or flakes outside this track, or `none`).
- `node autobuild/checks/s01-baseline.mjs` passes (at least 950 files and 33,500 tests, sums agree,
  its commit has the plan commit's code, sources under `.tmp/tvsp2/`), and `node tools/test/count.mjs
  --show tools/test/count-baseline.json` exits 0.
- `node autobuild/checks/count-mutations.mjs` passes.
- `node autobuild/checks/kpi-section.mjs TVSP2S01 KVSP1:4 KVSP2` passes; `pnpm lint`, `pnpm check`,
  `node autobuild/checks/guards.mjs`, `loosening.mjs`, `scripts.mjs` and
  `node autobuild/checks/sensitive-k.mjs --always` (K1/K2 at target, not below your line) pass.
- No process of yours is left running (vmstat, vitest, verify).

## Out of scope

- Any speed-up or repair (TVSP2S03 to TVSP2S07); any change to a test, a check, a tool, CI or a limit.
