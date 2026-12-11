# TPERFS02a · The scoped-read benchmark: a ready unit index, both scopes, a gate, the plans before the repair

## Outcome

`pnpm kpi:k3 --scoped` measures exactly what QPERF.2 of `autobuild/SPEC.md` promises, and can
fail a build on it: the list page read by a role "my units" and by a role "my units and below"
over an **indexed, ready** `orgUnit` field, on the K3 data set (2,000,000 records in one tenant),
at 13, 201, 2,000 and 10,000 unit ids, against the target of K3's list page (p95 at most 300 ms;
design part 12 names no other target). This step builds the measurement and records the state
**before** the repair, with the plans, so TPERFS02b starts from facts. It repairs nothing in the
record store.

**Why it is needed.** T12CS11's reading (list p95 215 ms at 13 ids, 685 ms at 2,000, 2,395 ms at
10,000) was taken with the unit field's index **not ready** (the K3 data set indexes `status`,
`amount`, `day` only), with "my units and below" only, report only, and **before** T12C's last
repair of `in` lists (`packages/records/src/sql/compile.ts`: a field against constants is one
`= any(array[…])`, a scalar subquery from 100 constants). So today's numbers are unknown.

**What to build** (in `tools/perf/k3-scoped.ts`, the `--scoped` part of `tools/kpi/k3.mjs`, their tests):

1. **The unit field is indexed and ready.** The harness keeps presenting the `assignee` field as
   type `orgUnit` in its own schema view, now flagged `indexed`. Before measuring it makes the
   field's index entries complete for the K3 tenant, with the store's own expressions
   (`indexValueSql`, `indexColumnOf`, the table `indexTableOf()` names for the layout; compare
   `entrySql` and the state rows in `tools/perf/seed.ts`), then its state row ready; as the
   migrator with the tenant set; nothing to do when it is already ready; a run that was stopped
   half way is completed by the next one; `vacuum (analyze)` after a fill. The reading is "not
   measured" (exit 1, a "no reading" row) unless the field is ready. The fill is the harness's
   own set-based statement, not the product's `fillRecordIndex`
   (`packages/records/src/index-fill.ts`): that one commits a `commitChange` per 1,000 records
   and waits 60 seconds per state row, which over 2,000,000 records would take hours and write
   audit and outbox rows into the K3 tenant. So a harness test proves the two agree: records
   written through the store (whose write path calls `maintainIndex`) on a field flagged
   `indexed`, their entries read, deleted and filled again by the harness's statement, give the
   same rows of the index table, in both layouts (two tenants pinned with `setRecordStorage` of
   `@erp/db/storage`, as `packages/records/test/layouts.test.ts` does).
2. **K3 itself stays what it is.** `tools/perf/model.ts`, `tools/perf/k3-run.ts`,
   `tools/perf/seed.ts` and `tools/kpi/k3-ready.mjs` are not changed. After a scoped run,
   `node tools/kpi/k3-ready.mjs` still exits 0 and `pnpm perf:seed` still answers "already done".
3. **Both scopes, four sizes.** For `user.orgUnits` ("my units") and `user.orgUnitsBelow` ("my
   units and below"): the same query as today (filter, sort, page 1 and a late page, 100 timed
   runs after 5 warm-ups), at the real ids (a quarter of the distinct values) and padded to 201,
   2,000 and 10,000 ids. Per scope and size: list p95, policy build time, the plan counts
   (`indexPlanCounts`), the visible records. A request pays both the policy build and the list,
   so a size is judged on `listP95Ms + policyBuildMs` (T12CS11 read 0.2 to 3.9 ms of policy
   build).
4. **The pages are the right ones.** Once per scope and size, page 1 and the late page are read
   again with `RECORD_INDEX=off` and must hold the same record ids in the same order; a
   difference ends the run with a refusal that says so (no reading).
5. **The result.** The line `K3_SCOPED_RESULT {json}` keeps its members and gains `targetMs`
   (300), `scopes` and `pass`; `runScoped` writes the same object, with `step` (the step tag) and
   `at` (ISO time), to `docs/acceptance/k3-scoped.json`:
   `{ step, at, targetMs, records, unitFieldIndexReady, scopes: [{ scope: 'orgUnits' |
   'orgUnitsBelow', sizes: [{ unitIds, visible, listP95Ms, policyBuildMs, plan: { lookup, walk1,
   walk2, scan } }] }], worstListP95Ms, pass }`. `pass` is true exactly when the unit field is
   ready and every `listP95Ms + policyBuildMs` of both scopes is at most `targetMs`. The `K3 scoped` row of
   `docs/KPI_LOG.md` names both scopes, the worst p95 and the verdict; its text no longer says
   "report only" or "read conditions are never index candidates". Nothing is written into
   `autobuild/kpi.json`.
6. **The gate.** `pnpm kpi:k3 --scoped --gate` exits 1 when `pass` is false; without `--gate` it
   exits 0 once measured.
7. **The plans.** `pnpm exec tsx tools/perf/k3-scoped.ts --explain <file>` (the harness itself,
   after a `pnpm kpi:k3 --scoped` run has seeded and migrated) prepares as usual (the unit field
   ready), then writes, for each scope at 10,000 ids, every statement `list` sent for page 1 and
   for the late page, with its `EXPLAIN (ANALYZE, BUFFERS)` (run with the same parameters, as the
   same database role, the tenant set). It writes plans only: no timed runs, no
   `K3_SCOPED_RESULT` line, no `docs/acceptance/k3-scoped.json`, no `docs/KPI_LOG.md` row; exit 0
   once the file is written.

**Then measure and write down** (one run at a time, each long command in the background, waited
for with a few blocking waits of up to 9 minutes; the first run seeds 2,000,000 records):
`K3_STEP=TPERFS02a pnpm kpi:k3 --scoped`, then
`pnpm exec tsx tools/perf/k3-scoped.ts --explain autobuild/reports/TPERFS02a-explain-before.txt`.
Do not make the reading pass here. The gate does not measure again: it reads your
`docs/acceptance/k3-scoped.json`, which must be newer than every file under `tools/perf` and
`tools/kpi`, so take the reading after your last edit there.

Builder rule 14 of `autobuild/RULES.md`: this is the platform's own measurement harness; no search
is needed. Percentiles and timing: use what `k3-scoped.ts` has.

## Read

- `autobuild/SPEC.md` (QPERF.2); `docs/design/part-12.md` sections 2.6 and 2.7
- `tools/perf/k3-scoped.ts`, `tools/perf/test/k3-scoped.test.ts`; `tools/kpi/k3.mjs`
  (`scopedRow`, `runScoped`, the `--scoped` branch), `tools/kpi/test/k3.test.ts` (the scoped cases)
- `tools/perf/model.ts`, `tools/perf/seed.ts` (`entrySql`, the state rows, the "already done"
  test), `tools/kpi/k3-ready.mjs` (read only)
- `packages/records/src/store/index-entries.ts` (`maintainIndex`, `indexValueSql`), `index-plan.ts`
  (its header), `list.ts`
  (`list`, `attempt`); `packages/records/src/sql/compile.ts` (the `in` case);
  `packages/permissions/src/vars.ts` (`expandRoleVars`: more than 200 ids become an `or` of `in`
  nodes of at most 200); `packages/records/src/index-fill.ts` (its header);
  `packages/records/test/layouts.test.ts` (two layouts in one run)
- `autobuild/archive/T12C/reports/T12CS11.md`; `docs/HOWTO.md` "Check that K3's record index is ready"
  and "Name a record table in SQL" (the check `record-tables` reads the harness too)

## Owns

- `tools/perf/k3-scoped.ts`, `tools/perf/test/k3-scoped.test.ts`, `tools/kpi/k3.mjs` (the scoped
  part only: `scopedRow`, `runScoped`, the `--scoped` branch), `tools/kpi/test/k3.test.ts` (the
  scoped cases)
- `docs/acceptance/k3-scoped.json`, `docs/KPI_LOG.md` (rows the command appends)
- `autobuild/reports/TPERFS02a.md`, `autobuild/reports/TPERFS02a-explain-before.txt`
- `docs/DECISIONS.md`: lines `- TPERFS02a: …` at the end (one says that a size is judged on
  `listP95Ms + policyBuildMs`)

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: `packages/` (no product code
  changes here), the K3 definition (`tools/perf/model.ts`, `tools/perf/k3-run.ts`,
  `tools/perf/seed.ts`, `tools/kpi/k3-ready.mjs`, `tools/kpi/k3-compare.mjs`), frozen contract
  files, `apps/`, `e2e/`, `templates/`.

## Interfaces

- Provides to TPERFS02b, TPERFS03 and TPERFS06: `pnpm kpi:k3 --scoped [--gate]`, the option
  `--explain <file>`, `docs/acceptance/k3-scoped.json` in the shape above, and the report.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/perf/test tools/kpi/test/k3.test.ts` passes, with cases for: the schema view
  (type `orgUnit`, `indexed`), the preparation's statements, the harness fill against
  `maintainIndex` in both layouts, both scopes, `pass` (true, false by one size, false by the
  policy build tipping a size over, false by a field that is not ready), the row, `--gate`.
- `K3_STEP=TPERFS02a pnpm kpi:k3 --scoped` wrote `docs/acceptance/k3-scoped.json` with
  `unitFieldIndexReady: true`, both scopes and the four sizes each, after your last change under
  `tools/perf` and `tools/kpi` (the gate reads it and does not measure again; `pass` may be false
  here).
- After it, `node tools/kpi/k3-ready.mjs` exits 0.
- `autobuild/reports/TPERFS02a-explain-before.txt` holds the plans of both scopes at 10,000 ids.
- The report has, after the usual lines: a table of every scope and size (p95, plan counts); a
  line `Where the time goes:` that says, from the plans, which node costs what at 10,000 ids (the
  walk's candidates, the rows the read condition is tested on, the cost of testing one row
  against the id list, planning time, parameters); and a line `For TPERFS02b:` with what the
  plans suggest.

## Out of scope

- Any change to `packages/` (TPERFS02b); making the reading pass; K3's own reading; any screen
  (builder rule 16).
