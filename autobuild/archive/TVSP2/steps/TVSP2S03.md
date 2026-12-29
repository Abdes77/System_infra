# TVSP2S03 · The tests seen failing on GitHub (implies, tenant-restore cli, request-path) repaired by cause and proven under load

## Outcome

Three of main's tests failed on GitHub's verify job and passed on a rerun (`autobuild/FINDINGS.md`,
last lines; QVSP2.2 of `autobuild/SPEC.md`, KPI KVSP3):
- `packages/records/test/scope-index-review/implies.test.ts` "over 4,000 generated rules: every
  admitted record holds a candidate id": 5 s timeout (run 50158988632; also in TVSP's closing run);
- `tools/tenant-restore/test/cli.test.ts` "capture needs the fake source; sweep removes nothing
  young": capture answered `source_failed` under load (pull request 57, head c1767744; its case
  limit is `CASE_MS` 90 s);
- `packages/server/test/request-path/request-path.test.ts` "with unsafeDbEnv('superuser') the
  server entry refuses to start": 5 s timeout (12 December).

After this step each passes in 20 of 20 runs while the real verify phases run beside it (the
harness `tools/test/under-load.mjs`, with `--limit-ms 90000` for the cli case: TVSP2S02), and where
the measurement shows a test slow or flaky, the cause of its cost or failure is gone. Read
TVSP2S01's `Named tests:`, `Limits:` and `Causes:` first.

**Measure, then repair by cause.** For each test: its durations in TVSP2S01's runs, a short harness
run (`--runs 5`, log `.tmp/tvsp2/s03-load-<name>-before.log`) before any change, and its GitHub log
(`gh api`, REST only: `repos/Abdes77/System_infra/actions/jobs/<job id>/logs`). Repair where it is
slow (over 3.5 s of its 5 s under load, or 70 % of its own limit) or failed; otherwise write its
numbers and leave it.
- **request-path** (cause found by the plan review): `apps/client/server/index.ts` imports
  `@erp/server` statically and builds the app (`createApp`) at module load, before `start` calls
  `assertSafeDbRole`, so the refusal waits for the whole server to load and transpile (GitHub is
  always cold). Repair: load `@erp/server` and build the app only after the role check, so a refused
  start never loads it. Behaviour-identical: the same refusal message and exit code, the same
  startup otherwise, the same exports for the files that import the entry
  (`packages/server/test/isolation/theme-public.test.ts`, `isolation/workspace.test.ts`,
  `workspace/host.test.ts`, `request-path/one-reporter.test.ts` (reads the `createApp(` call),
  `tools/rehearse/test/switch.test.ts`, `tools/dev/stack.mjs`, `tools/rehearse/upgrade.mjs`); every
  one of them passes unchanged. This file is the only sensitive file this step may change; the next
  step, TVSP2S04, reviews it independently. The test itself keeps starting the real entry and
  seeing it exit non-zero with `superuser` on stderr.
- **implies**: pure CPU over 4,000 generated rules (parse, plan, judge). Profile it (`node
  --cpu-prof` or `performance.now()` around its parts, temporarily) before changing anything; work
  the test repeats per rule that does not depend on the rule can be done once. The 4,000 rules, the
  generator seed and every assertion stay (`n < 4_000;` stays: the gate greps it).
- **cli capture**: find why capture answers `source_failed` only under load (a fixed wait or timeout
  inside the test's kit, a shared resource, a race with another file's databases) and fix that
  cause; `CASE_MS` stays 90,000 (the gate greps it). The fake source and tenant restore's
  `capture.ts`/`cli.ts` are guarded: a cause there goes under `For the chain session:`.

Repair in the tests and their helpers, in a test helper inside src (`packages/*/src/testing.ts`),
or in the entry as above. Other product source that is not on the sensitive list may change only
when behaviour-identical, listed in `Changed product files:`. **Moving a case's work into a hook
(`beforeAll`, `beforeEach`) to get the case under its limit is not a repair**: the work still runs,
and the limit then no longer covers it.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`), except
`apps/client/server/index.ts`, which this step may change as described above and TVSP2S04 then
reviews independently. A cause found in a guarded path is not repaired in this track: write it
under `For the chain session:` in your report, with its numbers. No package script but `test` and
`verify` may change (`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the
numbers would justify goes under `For the chain session:` as well.

## Read

- `autobuild/reports/TVSP2S01.md` (`Named tests:`, `Limits:`, `Causes:`, `GitHub:`)
- the three test files and the helpers they import; `apps/client/server/index.ts`
- `docs/HOWTO.md`, section "Write a test that runs beside the whole suite"

## Owns

- the three test files and their test helpers; `packages/*/src/testing.ts` helpers they use
- `apps/client/server/index.ts` (the repair above only)
- `docs/DECISIONS.md`: `- TVSP2S03: …` lines at the end (each cause and its repair, with seconds)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: the other sensitive product
sources, the harness, the count tool and its baseline, the verify runner, `vitest.config.ts`,
`tools/db/`, `tools/kpi/`, `package.json`, `.env.test*`, frozen contract files, `tools/accept/`,
`.github/`, `autobuild/checks/`.

## Interfaces

- Consumes: the TVSP2S01 baseline, `under-load.mjs --limit-ms` (TVSP2S02). Provides the repaired
  entry that TVSP2S04 reviews.

## Done when

- Verify is not this step's gate (whole verify is at its 1,000 s): the gate runs guards, loosening,
  scripts, the report check, typecheck, lint, check, the three files with the harness test, the
  three vitest shards with `count.mjs --compare`, K1/K2 (`node autobuild/checks/sensitive-k.mjs`),
  `pnpm test:legacy` (250 s), `pnpm test:split` (960 s), then the three harness runs (20/20 each)
  and `node autobuild/checks/clean-db.mjs`.
- `pnpm exec vitest run packages/records/test/scope-index-review/implies.test.ts tools/tenant-restore/test/cli.test.ts packages/server/test/request-path/request-path.test.ts tools/test/under-load.test.ts`
  passes, and so does every importer of the entry named above, alone.
- The three harness commands of this step's checks each exit 0 (20/20); run them in the background
  (`> .tmp/tvsp2/s03-load-<n>.log 2>&1`), blocking waits of at most 4.5 minutes.
- `node autobuild/checks/report-lines.mjs TVSP2S03 'Cause implies:' 'Cause cli:' 'Cause request-path:' 'under-load: ' 'For the chain session:'`
  passes: per test its cause (or "not repaired: <numbers>"), seconds before and after alone and
  under load, the three `under-load:` summaries, `Changed product files:` and
  `Changed sensitive files:` (each file, the entry included, or `none`).
- `docs/DECISIONS.md` ends with your `- TVSP2S03:` lines; you ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer): compare the three files, their helpers and the entry with the plan
commit (`node autobuild/checks/base.mjs`): every assertion, rule, seed, message and limit is still
there and checks the same thing; no case's work moved into a hook to get under its limit; the entry
refuses before it loads the server and is otherwise behaviour-identical. Run each changed test file
alone with `--reporter=json --outputFile.json=.tmp/tvsp2/s03-review-<name>.json` and
`node tools/test/count.mjs --compare tools/test/count-baseline.json` on that report (read the lines
for that file); run a harness command only for a test you changed yourself. Do not run pnpm verify,
the shards, test:split or the selftest; the gate runs them after you. Run
`node autobuild/checks/clean-db.mjs` last.

## Out of scope

- Any other slow test (TVSP2S05, TVSP2S07); the vitest layout and workers (TVSP2S06); documents.
