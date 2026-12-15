# TVSPS02 · `pnpm verify` runs its phases in parallel and writes the vitest report; the licence check by cause

## Outcome

`pnpm verify` does the same work as today, every check and every test, but no longer waits for
one phase to end before the next independent one starts, and its slowest check no longer does
the same work fifty times (QVSP.2 of `autobuild/SPEC.md`). Read TVSPS01's report first
(`autobuild/reports/TVSPS01.md`, lines `Phase …` and `Causes:`): it says how many seconds each
phase takes on this machine and which of the items below pay.

**1. Parallel phases** (`tools/verify.mjs`, plain Node, no dependency: it runs before
`node_modules` exists, so rule 14 of `autobuild/RULES.md` does not bring in a runner package).

- `node tools/db/ensure.mjs` first, alone (the tests and `check:deploy-build` need the database).
- Then `pnpm typecheck`, `pnpm lint`, `pnpm check` and `pnpm test` start without waiting for each
  other. Choose by measurement how they share the 4 CPUs: all at once, or the test phase beside
  one lane that runs typecheck, lint and check one after another (the tests are the longest
  phase; starving them makes tests that are near their 5 s limit fail, which is the problem this
  track exists to fix). Measure at least two arrangements with whole `pnpm verify` runs and give
  the seconds in the report.
- The labels stay exactly `pnpm typecheck`, `pnpm lint`, `pnpm check`, `pnpm test` (and
  `node tools/db/ensure.mjs`). A failing phase prints `verify: FAILED at "<label>"` and verify
  exits non-zero; the phases still running are then stopped with their whole process tree (no
  orphaned vitest worker or tsc) and are not reported as failed. When two fail, both are named.
  Success prints `verify: <label> ok in <s> s` per phase and ends with `verify: ok in <s> s`.
  `tools/checks/verify-selftest.mjs` (plants one violation per phase and expects that line) must
  stay true without edits to its expectations.
- Output stays readable: a phase that runs beside others is buffered and printed in one block,
  under its label, when it ends (on failure too); the test phase may stream.
- The test phase also writes vitest's JSON report: `.tmp/verify/` is emptied when verify starts
  and the test phase adds `--reporter=default --reporter=json --outputFile.json=.tmp/verify/vitest.json`
  (if a later step runs several vitest processes, one file each in that folder). TVSPS05 and
  TVSPS06 run `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`
  after the gate's verify.
- Put the runner (start, buffer, stop a tree, exit code) in an importable module, for example
  `tools/verify-run.mjs`, used by `tools/verify.mjs`, and prove it in
  `tools/test/verify-runner.test.ts` with fake phases (tiny `node -e` commands): all pass → 0
  and every `ok in` line; one fails → non-zero, `verify: FAILED at "<its label>"`, the slow
  sibling is stopped (its child process is gone) and not named as failed; two fail → both named;
  the first phase (ensure) failing → nothing else starts. Extend
  `tools/test/verify-no-browser.test.ts` so it also reads the runner module (it reads
  `tools/verify.mjs` today); never narrow it.

**2. The licence check by cause** (`tools/checks/licences.mjs`). Today it runs
`license-checker-rseidelsohn` twice (all and production) from the root and from each workspace
folder: about fifty walks of the same pnpm store, 90 to 115 s (measured 115 s on 15 December).
`pnpm licenses list --json` and `pnpm licenses list --json --prod` read the same packages in
about 1.4 s together (measured at planning: 740 entries across all licences). Replace the walks
with one pass that gives the same package set and the same production/development split, or,
if you cannot show that, keep the walks and cache their package list in
`node_modules/.cache/erp-licences/` keyed by the sha256 of `pnpm-lock.yaml`,
`node_modules/.modules.yaml` and `tools/checks/licences.mjs` (the verdict and the
`THIRD_PARTY.md` part still run every time; a missing or unreadable cache means a full scan).
Either way:
- Prove equivalence before you switch: a one-off script in `.tmp/` (not committed) lists the old
  and the new package sets (`name@version`, licence, dev or production) and their differences;
  paste its summary into the report (`Licences:` line: old count, new count, only-old,
  only-new, verdict differences). A package the old check saw and the new one does not, or a
  production package the new one calls development, is a loosening: fix it or keep the old path.
- The fixture mode (`packages.json` in the root folder, used by `pnpm check:selftest`) and every
  existing fixture under `tools/checks/fixtures/licences/` keep working unchanged; the allowed
  and development-only lists and the `THIRD_PARTY.md` rule do not change.

**3. Optional, only where TVSPS01's numbers show it pays:** `tools/checks/run.mjs` may run the
checks of `tools/checks/index.json` concurrently (same list, same arguments, output per check in
one block, the same `check failed: <names>` line), and `tools/checks/selftest.mjs` may run its
fixture cases concurrently with the same verdicts. `turbo.json` may stop serializing
`typecheck` behind `^typecheck` only through turbo's documented transit-node pattern (a
`transit` task with `dependsOn: ["^transit"]`), so a change in a dependency still invalidates
the dependents' cached typecheck: prove it by changing a type in `packages/db/src` (then
reverting) and showing that `pnpm typecheck` re-checks and fails a dependent package.

Never: drop or skip a phase, a check or a test; change what a check accepts; raise a time limit.

## Read

- `autobuild/reports/TVSPS01.md`; `autobuild/SPEC.md`
- `tools/verify.mjs`, `tools/checks/verify-selftest.mjs`, `tools/test/verify-no-browser.test.ts`
- `tools/checks/run.mjs`, `tools/checks/index.json`, `tools/checks/selftest.mjs`,
  `tools/checks/licences.mjs`, `tools/checks/lib.mjs` (`workspaceFolders`, `finish`),
  `tools/checks/fixtures/licences/`
- `turbo.json`, `package.json` (scripts)

## Owns

- `tools/verify.mjs`, a new runner module beside it (for example `tools/verify-run.mjs`),
  `tools/test/verify-runner.test.ts`, `tools/test/verify-no-browser.test.ts` (extend only)
- `tools/checks/licences.mjs`, `tools/checks/run.mjs`, `tools/checks/selftest.mjs`, new fixture
  cases under `tools/checks/fixtures/licences/` if the new code has a new way to fail
- `turbo.json` (only as in item 3)
- `docs/DECISIONS.md`: lines `- TVSPS02: …` at the end (arrangement chosen with its seconds;
  licence engine chosen and the equivalence result)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: `packages/`, `apps/`,
`vitest.config.ts`, the count tool and its baseline (`tools/test/count*`: TVSPS01's guard),
`tools/accept/suites.json` (the 1,000 s limit), frozen contract files, `.github/` (the workflow
still runs `pnpm verify` in job `verify`).

## Interfaces

- Consumes: `tools/test/count.mjs` and `tools/test/count-baseline.json` (TVSPS01).
- Provides: verify's phase lines (`verify: <label> ok in <s> s`, `verify: ok in <s> s`,
  `verify: FAILED at "<label>"`) and the vitest JSON report(s) in `.tmp/verify/`, used by the
  gates of TVSPS05 and TVSPS06 and by TVSPS03 if it splits the test phase.

## Done when

- `pnpm verify` is not the gate of this step (the whole command still exceeds 1,000 s); the gate
  runs it in pieces: `node tools/db/ensure.mjs`, `pnpm typecheck`, `pnpm lint`, `pnpm check`,
  the three vitest shards and the count compare (see `autobuild/plan.json`). You need not run
  the shards yourself when your whole verify runs below passed and
  `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` passes after
  the last one.
- You ran the whole `pnpm verify` at least twice in the background (`> .tmp/tvsp/s02-verify-<n>.log
  2>&1`, waited for with blocking waits of up to 9 minutes): it exits 0, prints every phase's
  `ok in` line and `verify: ok in <s> s`, and `.tmp/verify/vitest.json` exists afterwards. The
  report has `Verify run <n>: <seconds> s` lines and the per-phase seconds against TVSPS01's.
- `node tools/checks/licences.mjs` exits 0 within 60 s (the gate allows 60 s), and the report has
  the `Licences:` equivalence line.
- `pnpm exec vitest run tools/test/verify-runner.test.ts tools/test/verify-no-browser.test.ts tools/checks/test` passes.
- `pnpm check` still lists every check of `tools/checks/index.json` it listed before.
- `docs/DECISIONS.md` ends with your `- TVSPS02:` lines.

Review focus (for the reviewer): verify still fails at each phase with its label and stops the others' whole process trees; the licence check sees every package the old one saw with the same production/development split (rerun the equivalence script); nothing in `pnpm check` lost or narrowed.

## Out of scope

- The vitest configuration, workers, projects, global setup and scratch databases (TVSPS03);
  any test's speed (TVSPS04, TVSPS05); the CI workflow; documents other than DECISIONS
  (TVSPS06).
