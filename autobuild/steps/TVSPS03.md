# TVSPS03 · `pnpm verify` runs its phases in parallel, can run one phase alone and writes the vitest report; the licence check by cause

## Outcome

`pnpm verify` does the same work as today, every check and every test, but no longer waits for
one phase to end before the next independent one starts, and its slowest check no longer does
the same work fifty times (QVSP.2 of `autobuild/SPEC.md`). Read TVSPS01's report first (`Phase …`
lines with their CPU seconds, `Causes:`): it says what each phase costs and which items pay.

**1. Parallel phases.** `tools/verify.mjs` plus a runner module `tools/verify-run.mjs` (exactly
this name; later steps protect `tools/verify*`), plain Node, no dependency: verify runs before
`node_modules` exists, so rule 14 of `autobuild/RULES.md` brings in no runner package.

- `node tools/db/ensure.mjs` first, alone (the tests and `check:deploy-build` need the database);
  if it fails, nothing else starts.
- Then `pnpm typecheck`, `pnpm lint`, `pnpm check` and `pnpm test` without waiting for each
  other. Choose by measurement how they share the 4 CPUs: all at once, or the test phase beside
  one lane that runs typecheck, lint and check in turn (the tests are the longest phase; starving
  them is what made tests time out). Measure at least two arrangements on whole verify runs.
- Labels stay exactly `node tools/db/ensure.mjs`, `pnpm typecheck`, `pnpm lint`, `pnpm check`,
  `pnpm test`. A failing phase prints `verify: FAILED at "<label>"` and verify exits non-zero;
  the phases still running are stopped with their whole process tree (no orphaned vitest worker
  or tsc) and are not reported as failed; two failures are both named. Success prints
  `verify: <label> ok in <s> s` per phase and ends with `verify: ok in <s> s`.
  `tools/checks/verify-selftest.mjs` (plants one violation per phase, expects that line) stays
  true unchanged: it is protected in this step.
- A phase that runs beside others is buffered and printed in one block under its label when it
  ends (on failure too); the test phase may stream.
- `.tmp/verify/` is emptied when verify starts, and the test phase adds
  `--reporter=default --reporter=json --outputFile.json=.tmp/verify/vitest.json`.
  `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` is the check
  after every later verify.
- `node tools/verify.mjs --only <phase>` (`ensure`, `typecheck`, `lint`, `check`, `test`) runs
  ensure and then that one phase through the same code path, labels, output, `.tmp/verify/` reset
  and report; without `--only` verify runs everything. TVSPS04's gate runs `--only test`.
- `tools/test/verify-runner.test.ts` proves the runner with fake phases (tiny `node -e`
  commands): all pass → 0 and every `ok in` line; one fails → non-zero, its FAILED line, a slow
  sibling stopped (its child process gone) and not named; two fail → both named; ensure fails →
  nothing else starts; `--only` runs ensure and that phase only, an unknown name is refused.
  Extend `tools/test/verify-no-browser.test.ts` to read `tools/verify-run.mjs` too; never narrow it.

**2. The licence check by cause** (`tools/checks/licences.mjs`). It runs
`license-checker-rseidelsohn` twice (all and production) from the root and each workspace
folder: about fifty walks of one pnpm store, 115 s at planning. `pnpm licenses list --json` and
`… --prod` read the same packages in about 1.4 s together. Replace the walks with one pass that
gives the same package set and production/development split; if you cannot show that, keep the
walks and cache their package list in `node_modules/.cache/erp-licences/` (exactly this folder:
TVSPS06 deletes it for its cold run), keyed by the sha256 of `pnpm-lock.yaml`,
`node_modules/.modules.yaml` and `tools/checks/licences.mjs`; the verdicts and the `THIRD_PARTY.md`
rule still run every time; a missing or unreadable cache means a full scan. Either way:
- Prove equivalence before you switch: a script in `.tmp/tvsp/` (not committed) lists the old and
  new package sets (`name@version`, licence, dev or production) and their differences; the report
  line `Licences:` gives old count, new count, only-old, only-new, verdict differences. A package
  the old check saw and the new one does not, or a production package now called development, is
  a loosening: fix it or keep the old path.
- The fixture mode (`packages.json` in the root folder) and every fixture under
  `tools/checks/fixtures/licences/` keep working unchanged; the licence lists do not change.
- The gate runs it cold (cache folder deleted, at most 240 s) and warm (at most 60 s).

**3. Optional, only where TVSPS01's numbers show it pays:** `tools/checks/run.mjs` may run the
checks concurrently (same list and arguments, one output block per check, the same
`check failed: <names>` line); `tools/checks/selftest.mjs` may run its cases concurrently with the
same verdicts (the gate holds `pnpm check:selftest` to its 60 s limit). `turbo.json` may stop
serializing `typecheck` behind `^typecheck` only through turbo's transit-node pattern (a `transit`
task with `dependsOn: ["^transit"]`, `typecheck` depending on `^transit`), and only with a
committed test (in `tools/test/`) that asserts that pattern, so a dependency's change still
invalidates its dependents' cache; otherwise leave `turbo.json` alone.

Never: drop or skip a phase, a check or a test; change what a check accepts; raise a time limit.

## Read

- `autobuild/reports/TVSPS01.md`; `autobuild/SPEC.md`
- `tools/verify.mjs`, `tools/checks/verify-selftest.mjs`, `tools/test/verify-no-browser.test.ts`
- `tools/checks/run.mjs`, `index.json`, `selftest.mjs`, `licences.mjs`, `lib.mjs`
  (`workspaceFolders`, `finish`), `tools/checks/fixtures/licences/`; `turbo.json`, `package.json`

## Owns

- `tools/verify.mjs`, `tools/verify-run.mjs`, `tools/test/verify-runner.test.ts`,
  `tools/test/verify-no-browser.test.ts` (extend only), a turbo pattern test if item 3 applies
- `tools/checks/licences.mjs`, `run.mjs`, `selftest.mjs`, new licence fixture cases if the new
  code has a new way to fail; `turbo.json` (item 3 only)
- `docs/DECISIONS.md`: lines `- TVSPS03: …` at the end (arrangement with its seconds; licence
  engine and the equivalence result)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: `packages/`, `apps/`,
`vitest.*`, `tools/checks/verify-selftest.mjs`, the under-load harness, the count tool and its
baseline, `tools/accept/suites.json`, frozen contract files, `.github/` (job `verify` keeps
running `pnpm verify`), `autobuild/checks/`.

## Interfaces

- Consumes: `tools/test/count.mjs` and its baseline (TVSPS01); `tools/test/under-load.mjs` (TVSPS02).
- Provides: the phase lines, `--only <phase>`, and the vitest report(s) in `.tmp/verify/`, used by
  TVSPS04 to TVSPS06.

## Done when

- Verify is not this step's gate (the whole command still exceeds 1,000 s); the gate runs guard
  and loosening checks, the check list, ensure, typecheck, lint, the licence check cold and warm,
  `pnpm check:selftest`, `pnpm check`, the runner tests, `node tools/verify.mjs --only lint`, the
  three shards, the count compare and, last, the two harness runs.
- You ran the whole `pnpm verify` at least twice in the background (`> .tmp/tvsp/s03-verify-<n>.log
  2>&1`, blocking waits of at most 4.5 minutes or one read at the end): it exits 0, prints every
  `ok in` line and `verify: ok in <s> s`, and `.tmp/verify/vitest.json` exists. The report has
  `Verify run <n>: <s> s` lines, the per-phase seconds against TVSPS01's, and the `Licences:` line.
- `pnpm exec vitest run tools/test/verify-runner.test.ts tools/test/verify-no-browser.test.ts tools/checks/test` passes.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` passes after your
  last verify run (then you need not run the shards yourself).
- `docs/DECISIONS.md` ends with your `- TVSPS03:` lines.

Review focus (for the reviewer): run the four planted-failure cases of
`tools/checks/verify-selftest.mjs` by hand (plant the file, run `pnpm verify` in the background,
expect its `verify: FAILED at "<label>"` line and no orphaned process, remove the file); the
typecheck, lint and check cases end fast once siblings are stopped. Check that the licence check
sees every package the old one saw with the same split (rerun the equivalence script), and that
nothing in `pnpm check` was lost or narrowed.

## Out of scope

- The vitest configuration, workers, pool, global setup and scratch databases (TVSPS04); any
  test's speed (TVSPS02, TVSPS05); the CI workflow; documents other than DECISIONS (TVSPS06).
