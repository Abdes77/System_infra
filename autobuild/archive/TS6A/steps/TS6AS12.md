# TS6AS12 · Acceptance: run and record

## Outcome

The track's acceptance is measured and written down, from the files: the commands of
`autobuild/CHAIN.md` "A track is finished when" and the KPI table of autobuild/SPEC.md, through
`pnpm accept:run` with the track's own suites added to `tools/accept/suites.json`. This step has
no review and **repairs nothing**: a failing suite fails the gate, and the run goes to the rescue.
Never change product code, a test or a tool.

The step was started before the merge of main 6befe96f; its old readings and rows stay as history
and are not the acceptance. Everything below is measured on the merged, reviewed code (docs/DECISIONS.md,
"TS6A acceptance after the merge"). Before you start:
`pg_ctlcluster 16 main start`; delete what earlier runs left with `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`
as docs/HOWTO.md or the tool's header says. **Never run two of the runs below at the same time**, and
nothing heavy beside them: they share the CPUs, the database and its 100 connections.

1. **Suites.** `tools/accept/suites.json` already has `hosting` (step TS6AS10, 60 s) and `registry`
   (step TS6AS09, 60 s), and the seven `S09x:check` limits are 180 s. Keep every new or lowered limit at
   least 1.5 times its measured wall time. If a suite of item 4 needs room, take it by the rule of
   autobuild/CHAIN.md "Room in the acceptance time budget" (the sum with extras is 16,180 s of
   16,200 s; `S09x:check` may go to 160 s, since `pnpm check` took at most 105.6 s). Never raise a
   cap, never drop a suite, never lower `minPassed`. A limit main set (`kpi:k1` 240 s, `test:e2e`
   2,400 s, `test:split` 960 s) is not raised.
2. **One full `pnpm verify` to its end**, in the background, output to a file under .tmp/. It takes
   about 30 minutes here, over the 1,000 s limit of the gate, as on main: that is why the gate reads
   its result (`fullrun`) and does not run it again. The report has the line `Verify: exit 0` only if
   it is true, with the wall time and the counts. Run the probes `cases` and `testtime` on it.
3. **One full split run to its end**: `pnpm test:split --reporter=default --reporter=json
   --outputFile.json=.tmp/split.json`. Nine tests fail there on main without this track (the probe
   `split` names them); any other failure is a failure of this step. `test:split` stays as main
   recorded it in docs/acceptance/suites.json: do not run it through `pnpm accept:run`.
4. **The acceptance runs, one after the other**: `pnpm accept:run --only
   hosting,registry,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e --strict`, then
   `node tools/accept/run.mjs --floor`, then `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`
   (`node tools/kpi/k3-ready.mjs` before and after: a K3 reading without a ready record index is "not
   measured"). A suite that fails on something this track does not touch may run once more, and the
   report says so; a second failure is a failure.
5. **Not worse than main**: compare K1 to K7 with main's readings (`git show
   origin/main:autobuild/kpi.json`). A reading worse than main's is reported plainly.
6. **Rows in docs/KPI_LOG.md**, one each (date, `TS6AS12`, id, reading, note), added at the end:
   `KDB1`, `KDB2`, `KDB10` measured again (KDB2: states × roles × read/write cases passed, of how
   many; KDB10: credentials found in output, and how many commands and calls were scanned) and the
   split run. One line in docs/DECISIONS.md with the measured times and any limit you changed.

## Read

- autobuild/CHAIN.md "A track is finished when", "Room in the acceptance time budget", "Browser suite at its limit"
- autobuild/SPEC.md "KPIs of this track"
- tools/accept/run.mjs lines 1-60, tools/accept/suites.json (the shape of an entry)
- docs/HOWTO.md "Check that K3's record index is ready"; docs/KPI_LOG.md (its last rows)

## Owns

- tools/accept/suites.json (two entries, lowered timeouts), docs/acceptance/** (written by `pnpm accept:run`), autobuild/kpi.json (written by the KPI commands; main's entries copied back where not measured)
- docs/KPI_LOG.md (added rows), docs/DECISIONS.md (added lines)

## Do not change

- packages/**, apps/**, e2e/**, tools/db/**, tools/kpi/**, tools/checks/**, tools/accept/run.mjs, tools/accept/test/**, vitest.config.ts, playwright.config.ts, package.json
- `minPassed` downwards, the caps

## Done when

- the probes `suites`, `fullrun TS6AS12`, `cases`, `testtime`, `split` and `accepted` of
  `node autobuild/steps/ts6a-checks.mjs` each exit 0
- `node tools/checks/kpi-log.mjs KDB1`, `KDB2`, `KDB10` each exit 0
- `node tools/accept/run.mjs --floor`, `node tools/verify.mjs --only typecheck`, `--only lint` and
  `--only check` exit 0
- the report gives every reading of the spec's KPI table with target and verdict, K1 to K7 against
  main's readings, the measured times and the limits changed

## Out of scope

Repairs of any kind (a failure goes to the rescue); the documents and the build report section
(TS6AS13).
