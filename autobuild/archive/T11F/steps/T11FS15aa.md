# T11FS15aa · `pnpm kpi:lifecycle`: the tool that measures KL3, KL4 and KL5, on its own

## Why this step exists

T11FS15a built the command and it works, but two targets were missed (KL4: peak memory of a slice 449 and
462 MB, target 256; KL5: longest save during the drop 1,950 and 565 ms, target 500), so it ended BLOCKED.
This step keeps the tool; T11FS15ab repairs KL4 and T11FS15ac works on KL5. A miss this step records is
expected and stays recorded as a miss.

## Outcome

1. **The tool is back.** Apply `autobuild/failed/T11FS15a.patch` (`git apply --3way` or `git apply`);
   its report and its lines of `docs/DECISIONS.md` are in the tree already. What is measured, how, and the targets stay as they are.
2. **The ids carry the track id.** KL1 to KL5 are the names of `pnpm kpi:limits` (T06C), which writes the
   same keys to `autobuild/kpi.json`. The three readings of this command are written as `T11F-KL3`,
   `T11F-KL4` and `T11F-KL5` in `autobuild/kpi.json` and `docs/KPI_LOG.md`, also the ones the patch brings;
   `autobuild/kpi.json` holds no `KL3`, `KL4` or `KL5` of this track.
   The row `pnpm rehearse:archive` prints for KL5 changes its id the same way, if it writes one to the log.
3. **`--only KL3`, `--only KL4`, `--only KL5`** measures and records that one KPI, with `--gate` as before.
4. `docs/HOWTO.md` gets the row of the command, in the form of its neighbours.

## Read

- `autobuild/reports/T11FS15a.md`, `autobuild/steps/T11FS15a.md`
- `tools/kpi/lifecycle.mjs` (after the patch), `tools/kpi/logs.mjs`

## Owns

- `tools/kpi/lifecycle.mjs`, `tools/kpi/test/**`, `tools/perf/**`, `tools/rehearse/lib.mjs` (the id in the
  log row only) and its test, `package.json` (the script), `autobuild/kpi.json`, `docs/KPI_LOG.md`,
  `docs/HOWTO.md` (one row), `docs/DECISIONS.md` (lines appended)

## Do not change

- Product code, `tools/accept/**`, migrations, frozen files, `e2e/**`, any target.

## Done when

- `pnpm verify` exits 0, `pnpm test tools/kpi/test tools/perf tools/rehearse` passes
- `pnpm kpi:lifecycle` (no `--gate`) exits 0 and records the three readings, met or missed as measured
- `node tools/kpi/k3-ready.mjs` exits 0 before and after (if `erp_perf` is gone, `pnpm kpi:k3` first)
- the report has a `Wall times:` line and each reading with its target, a missed one called missed

## When a target is missed

Record it and go on: the two repair steps follow. Never loosen a target or tune the product here.

Rules: builder rule 14 does not apply. Choices: one line `- T11FS15aa: ...` at the end of `docs/DECISIONS.md`.

**Processes.** Never start `pnpm verify` or a test run in the background; a call that the tool moves to the
background at 600 s is waited for. Before you write the report, `ps -ef | grep -c "[v]itest"` must print 0.

**pnpm verify (owner rule of 18 December 2026).** This machine runs `pnpm verify` in about 1,700 s, over the
gate's 1,000 s limit, so the gate does not run it again: run `pnpm verify` once in the foreground after your
last code change and before the report, and give its exit code and time in the report. The gate checks that
`.tmp/verify/vitest.json` from that run passed and is newer than the step base, and runs
`pnpm typecheck && pnpm lint && pnpm check`. A test that fails is yours to fix; only the time may be over
1,000 s. A test outside this step that fails once (for example `packages/server/test/connectors/call.test.ts`,
deadlock `40P01`, a known flake of `autobuild/FINDINGS.md`): run verify again once and say so in the report.
