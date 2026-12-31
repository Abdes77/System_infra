# TVSP2S08 · Acceptance: three verify runs on a clean database (run 1 cold), split and legacy, self-test, acceptance suites, browser suite, K1/K2, the named tests under load

## Outcome

The track's target is shown with its own numbers (QVSP2.5 to QVSP2.7 of `autobuild/SPEC.md`; KPIs
KVSP1 to KVSP3 of `autobuild/plan.json`) and written where the next tracks look. This step changes
no code: it takes the readings its rows need, and the gate re-runs every suite with its own limit.
It adds rows and lines to `docs/KPI_LOG.md` and `docs/DECISIONS.md` only (rule 4 of
`autobuild/CHAIN.md`, "Rules that keep parallel tracks from colliding"). A KVSP1 reading over
850 s is not a failure of this step: write it with the verdict `missed` (and `, over the 1,000 s limit`
when it is), never leave it out. The same for split over 960 s and legacy over 250 s. If your prompt says the
gate failed on a suite, rerun that suite once; if it fails again, report `STATUS: BLOCKED` with the
numbers and repair nothing (the chain session decides). Since the merge of main d156b873f the suite holds about
84,000 tests in 2,123 files (57,600 in 1,525 before), and one whole verify takes about 1,570 s here
(`autobuild/reports/TVSP2-merge-main.md`): expect `missed, over the 1,000 s limit` in all three rows, and write
what each run says. A case that fails now and then in a file chain
A's session looks after (the list "Not yours" in `autobuild/steps/TVSP2S07.md`; main holds its repairs of them) is
named in the note of its row
and under `For the chain session:`; so is `packages/server/test/email/events.test.ts`, which failed once in
TVSP2S06 without a known cause: keep its output.

**Run only what the rows need**, one at a time, nothing else running (`pgrep -af
'vitest|playwright|tsx'` first), each in the background with blocking waits of at most 4.5 minutes:
1. Three whole verify runs, each into `.tmp/tvsp2/s08-verify-<n>.log` (n = 1, 2, 3):
   `node autobuild/checks/clean-db.mjs >> <log> 2>&1` first, then `pnpm verify >> <log> 2>&1`;
   run 1 cold (`TURBO_FORCE=true`), runs 2 and 3 warm; no limit stops a run. After run 3:
   `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`.
2. `pnpm test:split` once into `.tmp/tvsp2/s08-split.log` and `pnpm test:legacy` once into
   `.tmp/tvsp2/s08-legacy.log`, each to its end.
3. The six tests of KVSP3 with `tools/test/under-load.mjs --runs 20`, each into
   `.tmp/tvsp2/s08-load-<n>.log`: the three commands of this step's checks in `autobuild/plan.json`, and the
   three of TVSP2S03's (implies; request-path superuser with `--limit-ms 70000`, main's own limit for it;
   tenant-restore cli with `--limit-ms 90000`). Main has cut two of the three in `plan.json` into cases of their
   own, so their old names match nothing any more (`--name` must match exactly one test). Take the first part
   of each: `a locked tenant answers 402 on every procedure except those marked lockExempt (part 1)` in
   `request-path.test.ts`, and in `ai-eval/builder.test.ts` `plays every step of the script, so no case passes on a
   part of what it shows: <id>` with the id of the slowest case of `.tmp/verify/vitest.json`.
4. `pnpm kpi:k1 --gate` once, to its end and timed, into `.tmp/tvsp2/s08-k1.log`: its seconds against the 240 s of
   its suite are a **reading**, met or missed, that never blocks this track. Chain A's session repaired K1's
   time (pull request 181, in main): the suite's files share a process with fresh modules
   (`tools/kpi/k1.vitest.config.ts`); after the merge it read 211 s here with 3,376 cases. Its result is no
   reading: 0 leaks and the coverage are the gate's hard check (`sensitive-k.mjs`). Then `node
   tools/kpi/k1-selftest.mjs` once, timed, into `.tmp/tvsp2/s08-k1-self.log`: two whole runs of the suite (the green
   one and the one without the policy) and one run of listed files per other leak, so it cannot fit 300 s
   while one run takes over 150 s; its verdict against 300 s is a reading, its result is not (every planted leak
   must be found).
5. GitHub (`gh api`, REST only): main's latest completed `ci` run. Chain A's change of `ci.yml` is in main: the
   job `static` runs typecheck, lint and check, the job `tests` the test phase in three shards on a machine
   each (`node tools/verify.mjs --only test --shard <n>/3`), and `verify` only says whether all were green. Read
   `static` per phase and every shard (the longest and the sum). A run from before that change has one `verify`
   job, read as TVSP2S01 did; say which of the two forms you read. This branch gets a GitHub run only on its
   pull request, at the closing.
The rest (the verify self-test, check:selftest, the frozen and browser-gate
reviews, the vitest-based acceptance suites, K1/K2, test:e2e and its floor) is the gate's.

**Write:**
- `autobuild/reports/TVSP2S08.md`: `Verify run 1: <s> s | log .tmp/tvsp2/s08-verify-1.log | cold`,
  then runs 2 and 3 the same with `| warm` (`<s>` as each log's `verify: ok in <s> s` says), the
  compare line, `test:split: <s> s of 960 s, met|missed | log .tmp/tvsp2/s08-split.log`,
  `test:legacy: <s> s of 250 s, met|missed | log .tmp/tvsp2/s08-legacy.log`,
  `kpi:k1: <s> s of 240 s, met|missed | log .tmp/tvsp2/s08-k1.log` (when missed: `; chain A's session looks after it`), `kpi:k1:selftest: <s> s of 300 s, met|missed`, the six `under-load:`
  summaries as printed, `GitHub:`, `Changed product files: none`,
  `Changed sensitive files: none`, `For the chain session:` (timings and flakes outside the track,
  a missed self-test limit with its cause, or `none`).
- `docs/KPI_LOG.md`, in the section `## Track TVSP2`: three `KVSP1` rows of step `TVSP2S08` whose
  reading is exactly `run <n>: <s> s (cold|warm), met` or `…, missed` (`met` when at most 850 s; `missed, over the
  1,000 s limit` from 1,000 s;
  the seconds as in the report line), the note comparing with TVSP2S01's and TVSP2S05b's readings; one `KVSP2` row
  (files, tests, skipped and the tests the track added, from the compare line); six `KVSP3` rows
  (the `under-load:` summaries). Name any run you saw fail and then pass in the note of its row.
- `docs/DECISIONS.md`: `- TVSP2S08: …` lines at the end (readings, verdicts, anything not met).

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

- `autobuild/SPEC.md`; `autobuild/reports/TVSP2S01.md` and `TVSP2S05b.md` (the run and `Phase` lines,
  `GitHub:`), `TVSP2S07.md` (`Target:`), the `For the chain session:` lines of TVSP2S05b to TVSP2S07
- `docs/KPI_LOG.md` (section `## Track TVSP2`); `autobuild/checks/s08-report.mjs`

## Owns

- `docs/KPI_LOG.md` (rows in the section `## Track TVSP2`), `docs/DECISIONS.md` (lines at the end),
  `docs/acceptance/suites.json` (written by the gate's `accept:run`), `autobuild/reports/TVSP2S08.md`

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: all code (`packages/`, `apps/`,
`tools/`, `templates/`, `e2e/`, `vitest.config.ts`, `package.json`), frozen contracts, `.github/`,
`docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`, the documents of TVSP2S09 (`docs/ARCHITECTURE.md`,
`docs/HOWTO.md`, `docs/BUILD_REPORT.md`), `autobuild/checks/`.

## Interfaces

- Consumes everything of TVSP2S01 to TVSP2S07. Provides the readings TVSP2S09 writes up.

## Done when

- `node autobuild/checks/s08-report.mjs` passes (three runs in order, run 1 cold, each matched with
  its log; three KVSP1 rows with the same seconds and the right verdict);
  `node autobuild/checks/kpi-section.mjs TVSP2S08 KVSP1:3 KVSP2 KVSP3:6` and
  `node autobuild/checks/report-lines.mjs TVSP2S08 'GitHub:' 'For the chain session:'` pass; your
  `- TVSP2S08:` line is in `docs/DECISIONS.md`.
- The gate's long checks then pass: the whole verify once more under its unchanged 1,000 s
  (`node autobuild/checks/whole-verify.mjs`: one command when your slowest run was at most 950 s, else the
  same phases and tests in parts; main has deleted the helper of that second way, `autobuild/verify-split.mjs`, see
  "Open points" in `autobuild/reports/TVSP2-merge-main.md`), the count compare, split in three
  shards, legacy in two, the verify self-test, the acceptance suites, the K1 self-test, K1/K2 (0 leaks, full
  matrix, coverage not below the measured one; no time limit of the K1 suite), test:e2e with `--floor`,
  three of the harness runs. Allow about three hours.

## Out of scope

- Any repair of code or tests (report BLOCKED with numbers instead); `docs/ARCHITECTURE.md`,
  `docs/HOWTO.md` (the note on `node-fresh` TVSP2S06's report asks of this step too),
  `docs/BUILD_REPORT.md` (TVSP2S09); the closing of the track (pull request, merge
  of main, reading GitHub's run on it) belongs to the track session.
