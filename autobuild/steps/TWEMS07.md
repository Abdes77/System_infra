# TWEMS07 · Acceptance

## Outcome

The finished track is measured: the whole suite, KW1, KW2, no new browser test. The report says plainly what is not verified.

**Group B.** KW1 counts only with the proof against TINB2's routes (TWEMS05).

## Read

- autobuild/steps/TWEM-verify.md, its part for builders; autobuild/SPEC.md, "KPIs of this track"
- `grep -h "KW2:\|Contract drift:\|Findings:\|Copied files:\|For the chain session:" autobuild/reports/TWEMS0*.md`
- `tail -n 4 docs/KPI_LOG.md` (the row's shape)

## Owns

- docs/KPI_LOG.md (two rows at the end of the table), docs/acceptance/suites.json (only what `pnpm accept:run` writes), docs/DECISIONS.md (one line)

## Do not change

- all code, tests and tools

## Rules

Repairs nothing. Run in this order, each to its end:

1. `node autobuild/steps/twem-checks.mjs code TWEMS06` (it prints the number of tests) and `pnpm build:widget`; write the rows `| <date> | TWEMS07 | KW1 | <n> of <n> cases | ... |` and
   `| <date> | TWEMS07 | KW2 | <n> bytes gzip | ... |`, each note saying `target met` or `target missed`.
2. `pnpm accept:run --only check:selftest --strict`. Never without `--only`: any other call, an unknown option too, starts every suite.
3. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`. Only if `git rev-parse --is-shallow-repository` prints `true`: `git fetch --unshallow origin` first.
4. The full verify, **last**, as TWEM-verify.md says. Here only **exit 0** counts, no outside red: if only tests of others were red, run it once more; red again is `STATUS: BLOCKED` with the tests.

- Not `pnpm accept:run --only verify`: it stops at 1,000 s and would record a failure of time only. One line `- TWEMS07: ...` in `docs/DECISIONS.md` says that the full `pnpm verify` ran in this step, by the builder, with its exit code and time, and that the
  browser suite runs at closing (D12).
- A failing test of the track is `STATUS: BLOCKED`.

## Done when

- the line `Verify: exit 0`, and `Whole suite:` with files, tests, failures and time of that run
- `node tools/checks/kpi-log.mjs KW1` and `KW2` exit 0, both rows `target met`
- `node autobuild/steps/twem-checks.mjs code TWEMS07` exits 0: it reads KW1 from the kept report of the full run; `e2e/` is as the track found it, and no file under `apps/` or another package's `src/` names `@erp/inbox-widget-client`; no frozen contract file was changed by the track.
  Both are compared with what the track stands on (`b9abb275c`, TINB2's commit, until `main` contains it); `git diff origin/main` would show the work of others, also where autobuild/SPEC.md names it
- the report lines `KW1:`, `KW2:`, `Not verified:` (no real browser, no real website, the browser suite until closing), `Copied files:`, `Owed at closing: pnpm test:e2e, once, before the pull request` and `Deploy: nothing`

## Out of scope

- Documents (TWEMS08); `pnpm test:e2e` (closing); K1 to K7: the track changes no tenant data, sign-in, permission, migration or shell
