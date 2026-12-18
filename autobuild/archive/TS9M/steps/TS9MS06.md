# TS9MS06 · Acceptance: run the track's commands and record the readings

## Outcome

The track's acceptance commands (spec, "KPIs of this track"; design part 32, section 9, TS9M) have
run once on the final code and their readings are recorded in `docs/KPI_LOG.md`: KM1 (0 differences
in at least 20,000 generated pairs), K1 and K2 unchanged at target (no data path changed), K5 to K7
not worse than `autobuild/kpi.json` at the start of this step. This step builds and repairs
nothing: a failure is reported as BLOCKED with its diagnosis, so the run's rescue decides.

## Read

- `autobuild/SPEC.md` ("KPIs of this track")
- `docs/KPI_LOG.md` (the last table, for the row format: `| date | step | KPI | reading | note |`)
- `autobuild/kpi.json` entries `K1`, `K2`, `K5`, `K6`, `K7`

## Owns

- `docs/KPI_LOG.md`: added lines only (a heading line for track TS9M, then one row per reading)
- `autobuild/kpi.json` and `docs/acceptance/suites.json`, as the commands write them
- `docs/DECISIONS.md`: new lines at its end
- `autobuild/reports/TS9MS06.md`

## Do not change

Any code, test, check, tool or configuration: everything under `packages/`, `apps/`, `tools/`,
`templates/`, `e2e/`, the root `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`,
`.dependency-cruiser.cjs`, `vitest.config.ts`.

## Commands, in this order (each once; a failing one is run once more before it counts)

1. `pg_ctlcluster 16 main start` and `pnpm db:setup`; copy `autobuild/kpi.json` to
   `.tmp/kpi-before.json`.
2. `pnpm test packages/records/test/rollup packages/server/test/totals`: note the lines `KM1: ...`,
   `KM1 coverage: ...` and `MATCH: ...`.
3. `pnpm accept:run --only check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict` (long; run it in
   the background and wait), then `node tools/kpi/validate.mjs --pass K1 --pass K2`. Leave `verify`
   out: the gate runs the suite with `verify` itself afterwards.
4. `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`, `pnpm kpi:k7 --gate`; compare each reading with
   `.tmp/kpi-before.json`.
5. `node tools/checks/frozen.mjs --reviewed`.
6. `ls autobuild/reports/`: the review reports `TS9MS08.review.md` (covering TS9MS01 too),
   `TS9MS02.review.md` and `TS9MS03.review.md` exist and are not empty. A missing one: BLOCKED.

No browser suite is added by this track and `pnpm test:e2e` is not part of its acceptance (the track
session runs it at closing).

## Recording

- `docs/KPI_LOG.md`, one row each with step `TS9MS06` in the step column and the KPI id in the KPI
  column (`KM1`, `K1`, `K2`, `K5`, `K6`, `K7`; an older KM1 row of another track exists, so the step
  column tells them apart). The KM1 reading starts `<pairs> pairs, 0 differences` (plain digits),
  the note says "track TS9M" and gives the coverage line; K5 to K7 give the reading before and
  "not worse" or "worse".
- The report lists, each on its own line starting with the label: `KM1:`, `Suites:` (each suite of
  step 3 with pass or fail and its time), `K1:`, `K2:`, `K5:`, `K6:`, `K7:`, `Frozen:`, `Reviews:`,
  and `For the chain session:` (anything outside the track that failed, with evidence, or "none").

## Done when

- The checks of this step exit 0 (they run the commands above again, `verify` included).
- `docs/KPI_LOG.md` has the six rows of step `TS9MS06`.
- The report has every label listed above.
- No file outside "Owns" changed.

## Out of scope

Repairs of any kind; documents other than `docs/KPI_LOG.md` (TS9MS07).
