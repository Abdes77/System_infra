# TVSP2S05b · Measure the merged tree: test phase, one whole cold verify, split, legacy; a fresh test-count baseline; K1/K2 coverage

## Outcome

TVSP2S01 measured the tree of 18 December (1,007 files, 34,822 tests, verify 751 to 828 s). With main
merged there are about 1,520 files and 57,600 tests, GitHub's `pnpm test` takes 1,210 to 2,220 s and
turns red on a different test each time. This step says where that time goes now, which tests fail
or stand near a limit and why, and writes the count baseline every later step is held to. It
changes no code. Later steps take their files from this report, so names and numbers matter more
than prose.

**Runs**, one at a time, nothing else running (`pgrep -af 'vitest|playwright|tsx'` first), each in the
background with blocking waits of at most 4.5 minutes:
1. **The test phase alone.** The chain session already ran `node tools/verify.mjs --only test` on the
   merged tree: log `.tmp/tvsp2/m0-test.log`, CPU samples `.tmp/tvsp2/m0-vmstat.log`, its JSON report
   in `.tmp/tvsp2/m0/vitest.json`: 1,190.8 s, 1,523 files, 57,623 tests, one failure ("T07D attack 8" of
   `packages/server/test/isolation/formulas.test.ts`: the merge had written an `import()` the check
   `no-eval` refuses, repaired since). `count.mjs --write` refuses a report with a failure, so for the baseline run
   that file once more and give it with `--rerun`). Use it as `Test run 1` when it is sound: it reached its end, holds every
   test file, and nothing outside `docs/` and `autobuild/` changed since that a test reads. If it is not (or the files are gone:
   another container), run it once yourself after `node autobuild/checks/clean-db.mjs`, into
   `.tmp/tvsp2/s05b-test-1.log`, and copy `.tmp/verify/vitest.json` to `.tmp/tvsp2/s05b-test-1.json`.
2. **One whole cold verify** on a clean database (`clean-db.mjs`, then `TURBO_FORCE=true pnpm verify`)
   into `.tmp/tvsp2/s05b-verify-1.log`, report copied to `.tmp/tvsp2/s05b-verify-1.json`, with
   `vmstat 10` beside it. No limit stops it: let it end.
3. **Split:** `ERP_TEST_ENV=split pnpm exec vitest run --reporter=dot --reporter=json
   --outputFile.json=.tmp/tvsp2/s05b-split.json`, with the number of connections (`select usename,
   datname, state, count(*) from pg_stat_activity group by 1, 2, 3`) sampled every 5 s.
4. **Legacy:** `pnpm test:legacy --reporter=dot --reporter=json --outputFile.json=.tmp/tvsp2/s05b-legacy.json`.
5. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`. Typecheck, lint and check come from run 2.
A failed test is a reading, not a reason to run again. For each: run its file alone once and say
what fails it (time limit, other rows in the shared database, random ids, order).

**The baseline.** `node tools/test/count.mjs --write tools/test/count-baseline.json <report>` from the
run with the fewest failures; its failed files run once more together into
`.tmp/tvsp2/s05b-rerun.json`, given with `--rerun` (a file that fails there too must first be
explained; then take the other run's report). `node autobuild/checks/baseline-refresh.mjs --old
TVSP2S01` must then pass: it accepts a missing test only where main itself removed or renamed it.
This is the only step that writes the file.

**The report** `autobuild/reports/TVSP2S05b.md` (`s05b-report.mjs` reads these forms):
- `Test run 1: <s> s, <p> failed | log <log> | report <json>` and `Verify run 1: …` in the same form;
- `Phase typecheck: <s> | <note>`, the same for `lint`, `check`, `test:split`, `test:legacy` (the
  notes: passed or failed, files, tests, against 960 s and 250 s);
- `Failed: <file> > <test>: <cause> | <the step or pull request that repairs it>` for every failed
  test of the four reports: TVSP2S05c, TVSP2S05d, TVSP2S05e, pull request 115
  (`tools/autobuild/coord.test.ts`), chain A (an isolation assertion that fails now and then: a
  finding with its evidence, not this track's repair), "the merge, repaired", or `Failed: none`;
- `Slowest files:` (30 rows) and `Slowest tests:` (20 rows) from `node tools/test/count.mjs --slowest`;
- `CPU:` (idle over the run and in its last three minutes, worker occupancy as TVSP2S01 computed
  it), `Import:` (vitest's own shares; seconds of import per project; files per project),
  `Connections:` (peak per role and database under split, idle among them, refusals, of the 100 a
  fresh local server allows), `Old rows:` (per table of the platform, `auth`, queue and log schemas:
  rows left after the runs once `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` has run, against
  a clean database; which grow per run), `GitHub:` (main's last three `verify` jobs through `gh api`:
  seconds, failed tests), `Grown since TVSP2S01:`, `Count:` (the baseline and the
  `baseline-refresh ok:` line);
- `Limits:` and, after it, every file with a test of 3.5 s or more in any of the four reports, with
  the reading and the test's own limit; mark those within 20 % of it;
- `K coverage: <the K1 line> | <the K2 line>` as printed;
- `Causes:` ranked by seconds of wall time, each with its step: TVSP2S06 (layout, import, setup),
  TVSP2S07 (files); `For the chain session:`.
In `docs/KPI_LOG.md`, section `## Track TVSP2`: one `KVSP1` row (the cold verify, `met` or `missed`
against 850 s, and "over the 1,000 s limit" where it is) and one `KVSP2` row, step `TVSP2S05b`. In
`docs/DECISIONS.md` a `- TVSP2S05b: …` line.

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

- `autobuild/reports/TVSP2S01.md` (form and method; its figures are the old tree's)
- `autobuild/checks/s05b-report.mjs`, `autobuild/checks/baseline-refresh.mjs`; `tools/test/count.mjs` (header)
- `vitest.config.ts` (projects, `ALONE_FILES`, `workersFor`); `tools/db/global-setup.mjs` (`prepare`)

## Owns

- `tools/test/count-baseline.json`; `docs/KPI_LOG.md` (two rows), `docs/DECISIONS.md` (lines at the end),
  `autobuild/reports/TVSP2S05b.md`; scratch files under `.tmp/tvsp2/`

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: all code and tests, every tool.

## Interfaces

- Provides the baseline (guarded from here on), `Failed:` and `Limits:` (TVSP2S05c, TVSP2S05d,
  TVSP2S05e), `Causes:`, `CPU:`, `Import:` (TVSP2S06, TVSP2S07), `K coverage:` (every K1/K2 check).
- After a later merge of main the baseline is refreshed by the way written at the top of
  `baseline-refresh.mjs`, never by a build step.

## Done when

- `node autobuild/checks/s05b-report.mjs` and `node autobuild/checks/baseline-refresh.mjs --old TVSP2S01` pass.
- `node tools/test/count.mjs --show tools/test/count-baseline.json` and
  `node autobuild/checks/count-mutations.mjs` pass.
- `node autobuild/checks/kpi-section.mjs TVSP2S05b KVSP1 KVSP2` passes; the DECISIONS line is written.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the gate runs K1/K2 again.
- You ran `node autobuild/checks/clean-db.mjs` last.

## Out of scope

- Any repair, however small; the three-run acceptance (TVSP2S08).
