# TIMPSS10 · Exactly once, and speed

## Outcome

One hundred random stops in a load of 5,000 rows lose nothing and write nothing twice, and 100,000 records with references load within an hour, both measured by a command anyone can repeat.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, "KPIs of this track"; the design section 9; reports/TIMPSS08.review.md ("S10"), reports/TIMPSS04.md, TIMPSS08.md, TIMPSS10b.md, TIMPSS10b.review.md
- packages/server/test/intake/collect.slow.test.ts, mark.slow.test.ts; tools/kpi/lib.mjs, suite.mjs, intake-map.mjs, k3.mjs (`logRow`); tools/kpi/intake.ts is TIMPK's and stays

## Owns

- packages/server/test/intake/load-once.slow.test.ts, tools/kpi/intake-load.mjs (new); package.json (the one line `"kpi:intake": "node tools/kpi/intake-load.mjs"`)
- Repairs these measurements call for in the intake's files, each on a line `Outside Owns:`

## Do not change

- Other lines of package.json; tools/kpi files of others; the targets.

## Interfaces

- **KIMP4**: a seed gives 100 stops at any point (before, between and after commits, in T06C's job as well), in `create` and in `upsert` batches; the load has new rows, updates and a pass 2. The file runs **three seeds**, fixed in it; `KIMP4_SEED=<n>` runs that one instead. The seed stands in the test's title. The end is compared record by record with a load without stops: 0 duplicates, 0 lost, no `id_taken`, every link right, each ledger row settled once. Measure first how long a seed takes: the whole file stays under 40 minutes.
- **KIMP5**: 100,000 records of three types with references and money, through the real jobs, load ≤ 60 minutes and preview ≤ 10. Also one project of 250,000 staged rows whose second preview clears the first (no transaction over its 5 s). `--print`, `--gate`, `--step <id>` as the other KPI tools; `--records <n>` for a trial, which `--gate` refuses.
  It writes KIMP5 into autobuild/kpi.json with `detail` (both figures, the seconds of prepare, T06C's job, settle and verify, the machine's CPUs) and a row of docs/KPI_LOG.md. Without `--gate` a miss exits 0.
- Try both small first and repair. **The measurement that counts is the detached run**; its record holds a mark of the load's code, and S13a measures again only if that code changed.
- `estimatedSeconds` of the preview takes its constant from the trial; name it in the report if the final run differs by more than a third.
- **A miss** comes back as a new attempt: repair, or write `KIMP5 missed: <figure, what takes the time>`. The target stays; only the chain session may change it.

## Done when

- `pnpm test packages/server/test/intake` passes; typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS10` passes
- Report first, then `node autobuild/steps/timps-gate.mjs run TIMPSS10 KIMP4 KIMP5 --detach`, and end. The gate then asks `… measured TIMPSS10 KIMP4 KIMP5`
- The report has `Trials:` with the sizes and times tried, and the three seeds
- The reviewer plants a lost settle and a doubled hand-over and sees KIMP4 red with one seed; reads the tool for what it does not count; if it changed the load, it starts the same run detached as its last act. A reviewer never runs the full verify

## Out of scope

- K3 (S13a). Tuning past the target. The full verify: S13's run covers this step.
