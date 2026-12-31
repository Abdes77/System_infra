# TAB1S10 · KTB 1 and KTB 2: the draw is even, and no unit is lost, doubled or changed

## Outcome

`node tools/kpi/experiments.mjs --only KTB1,KTB2 --gate` measures the two promises of the engine on its real code: a unit never changes its version while shares grow, and splits are as even as chance (KTB 1); units survive killed processes and processes that work at once (KTB 2). Two planted faults prove that the measurement would notice.

## Read

- autobuild/steps/TAB1-common.md
- tools/kpi/limits.mjs whole (own database, `--only`, children that are killed, reading, log row, clean-up) and tools/kpi/limits-child.ts lines 1 to 120; tools/kpi/lib.mjs (`record`, `isMain`); tools/kpi/test/limits.test.ts lines 1 to 60
- packages/experiments/src/{draw,types}.ts; packages/server/src/experiments/{units,tenant-units,open}.ts; packages/server-admin/src/experiments/store.ts; packages/server/test/experiments/stand-in-kinds.ts
- tools/accept/suites.json (the entries `kpi:k1`, `check:selftest`, `kpi:k1:selftest`), tools/accept/run.mjs lines 1 to 50, tools/accept/test/accept.test.ts lines 165 to 205; the line `Selftest:` of autobuild/reports/TAB1S08b.md

## Owns

- tools/kpi/experiments.mjs, tools/kpi/experiments-child.ts, tools/kpi/test/experiments.test.ts (new); tools/accept/suites.json (three timeouts); docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json (written by the commands)

## Do not change

- Product code. The gates refuse every real kind and open only in the process of a software test, so the harness starts its children with `NODE_ENV=test` and calls `useStandInKinds()` of the tests: no other way round the gate. A fault the measurement finds in it is reported (`STATUS: BLOCKED`, with the history that shows it), never repaired or measured around.

## Interfaces

- `tools/kpi/experiments.mjs [--only KTB1,KTB2] [--part <name>] [--gate]`; an unknown id throws. Exports for its tests: `KPIS`, `parseArgs`, `ktb1Reading`, `ktb2Reading`. TAB1S12 adds KTB3 and KTB4, later tracks KTB7 to KTB10: keep one function per KPI and a table that lists them. Own database `erp_experiments_kpi`, dropped and created at the start and dropped in `finally` and on SIGINT and SIGTERM, as limits.mjs does; the harness refuses any other database name.
- Readings go through `record`, log rows through `logRow` of k3.mjs with the step from `KTB_STEP`, default `TAB1S10`. A measurement that broke records `value: null, pass: false` and exits 1. The harness has a deadline of its own, 1,000 s for KTB1 and KTB2 together, because the gate ends a run that is too long with SIGKILL, which no `finally` sees: at the deadline it stops its children, drops the database and records `null`. It also drops a database a killed run left, at its start.
- **KTB 1**, target "0 of 1,000,000 units change; at most 5 of 1,000 tests fail a chi-square at 0.001": (a) 1,000,000 units over 200 tests are noted at random moments of three stages with growing shares, drawn with `drawArm`; after the last stage each is asked again with its stored stage: how many got another version; and every one of 10,000 of them is asked through `drawUnit` against the database; (b) 1,000 tests with random shares of 2 to 4 versions and at least 5,000 units each: how many splits fail at 0.001 (critical values 10.828, 13.816, 16.266).
  The test ids and units come from `newId()` in half of the tests and are numbered in the other half. The seed of every random choice is printed, and `KTB_SEED` repeats a run.
- **KTB 2**, target "0 lost, 0 doubled, 0 with two versions in 1,000 histories": a history is one test of either home and 20 to 60 units, noted by two child processes at once with overlapping units, while the shares grow, visitors become persons, and in 300 of the 1,000 histories one of the two is killed with SIGKILL at a random moment of a call. A child prints `ACK <unit> <version> <stage>` only after the answer came back, and always what is **stored**: the answer of `drawUnit`, the `stored` of `noteTenantUnits`, never its own draw. Afterwards the parent reads the rows: every acknowledged unit has exactly one row with the acknowledged version, no unit got two different answers, and no person is counted twice.
  At least 200 histories must have a kill that landed inside a call, else the run is broken, not passed. Keep child processes alive over many histories, start only the killed ones anew (a start costs one to four seconds) and run four histories at a time.
- **Two planted faults**, `--fault overwrite` (the note function of the measurement's database is replaced by one whose `on conflict` writes the new draw) and `--fault early-ack` (the child acknowledges before the call returns): both must make KTB 2 find broken histories; a run with a fault exits 0 when it was found, 1 when it was not, and records no reading.
- **Acceptance list.** KTB 1 and KTB 2 stay out of it: the list with extras stands at 16,200 of 16,200 s, and a run of several minutes with 300 killed processes has no steady time. They run here, in TAB1S13 and at closing. But two suites the track makes longer are tight already: `kpi:k1` (limit 240 s, last 218.8 s) and `check:selftest` (limit 60 s, last 49.1 s). Run both, and `kpi:k1:selftest` (limit 300 s, last 53.9 s), which gives the room: set each to at least 1.5 times the time you measured now (rounded up to 10 s). The sums stay at or under 12,600 and 16,200 s and those caps are never raised, no `minPassed` changes, no suite is dropped. If the room is not enough, lower `kpi:rollout` (180 s, last 36.6 s) in the same way after running it. Leave `S097:kpi:k1` and `S099:kpi:k1` alone: their recorded times are old. The measured times go into the report and into one line of docs/DECISIONS.md.

## Done when

- `node tools/kpi/experiments.mjs --only KTB1,KTB2 --gate` exits 0 within 12 minutes, with a row for KTB1 and KTB2 in docs/KPI_LOG.md; both faults are found; `erp_experiments_kpi` is gone after a normal run, after Ctrl-C and after a failure
- `pnpm test tools/kpi/test/experiments.test.ts tools/accept` passes (readings that pass and miss, too few kills, the deadline, an unknown id, the caps)
- `pnpm accept:run --only kpi:k1,check:selftest,kpi:k1:selftest --strict` exits 0
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `KTB1:`, `KTB2:`, `Faults:`, `Timeouts:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Ask of each number what a wrong engine would have to do to pass anyway: units acknowledged but never compared, kills that land between two calls, a chi-square over too few units, a random choice that never repeats a unit. Plant a third fault of your own (a lost row) and see it found.

## Out of scope

- KTB 3 and KTB 4 (TAB1S12); any change of product code.
