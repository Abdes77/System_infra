# TS9MS09 · Acceptance against readings taken at the track's start commit

This step replaces TS9MS06 (rescue, 17 December 2026). TS9MS06 compared K5 to K7 with
`autobuild/kpi.json`, whose readings date from 12 December (track TPERF), before five days of merges
into `main`; its builder found signup 6.96 s against 3.37 s and the shell 298.81 kB against
297.79 kB and could not tell drift on `main` from this track. This step measures the reference
itself, at the track's start commit, on this machine, the same day.

## Outcome

The track's acceptance commands (spec, "KPIs of this track"; design part 32, section 9, TS9M) have
run once on the final code and their readings are recorded in `docs/KPI_LOG.md`: KM1 (0 differences
in at least 20,000 generated pairs), K1 and K2 unchanged at target (no data path changed), K5 to K7
at target and not worse than their readings at the track's start commit
`829192a156d0e9be25634c98ee21b5f5871656fb` (main as merged, plus the plan only; no product code of
this track). This step builds and repairs
nothing: a failure is reported as BLOCKED with its diagnosis, so the run's rescue decides.

## Read

- `autobuild/SPEC.md` ("KPIs of this track")
- `docs/KPI_LOG.md` (the last table, for the row format: `| date | step | KPI | reading | note |`)
- `autobuild/kpi.json` entries `K1`, `K2`, `K5`, `K6`, `K7`

## Owns

- `docs/KPI_LOG.md`: added lines only (a heading line for track TS9M, then one row per reading)
- `autobuild/kpi.json` and `docs/acceptance/suites.json`, as the commands write them
- `docs/DECISIONS.md`: new lines at its end
- `autobuild/reports/TS9MS09.md`
- `autobuild/reports/TS9MS09.kpi-start.json` (the start readings, written by you)
- a temporary git worktree at `.tmp/ts9m-start` (removed before you finish)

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
4. Start readings. `git worktree add --detach .tmp/ts9m-start 829192a156d0e9be25634c98ee21b5f5871656fb`,
   then in `.tmp/ts9m-start`: `pnpm install --frozen-lockfile --offline` (fall back to
   `pnpm install --frozen-lockfile` if the store lacks a package), then `pnpm kpi:k5`, `pnpm kpi:k6`,
   `pnpm kpi:k7` one after the other (never two servers at once; nothing else running). Write
   `autobuild/reports/TS9MS09.kpi-start.json` as
   `{ "commit": "829192a156d0e9be25634c98ee21b5f5871656fb", "K5": <the K5 entry of the worktree's autobuild/kpi.json>, "K6": ..., "K7": ... }`
   (the entries exactly as the commands wrote them). Then remove it: `git worktree remove --force .tmp/ts9m-start`
   and `git worktree prune`. Stop every server the commands started.
5. Final readings, in the repository root: `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`,
   `pnpm kpi:k7 --gate`. Compare with the start readings: K5 at most 25 % + 0.5 s slower, K6
   navigation p95 at most 25 % + 5 ms slower, shell at most 0.5 kB larger, K7 not lower. Timings
   vary with load: when K5 or K6 navigation is over its margin, run that one command again once,
   at the start commit and at the end, at a quiet moment, and use the second pair. A difference that
   stays is BLOCKED with the numbers; it is never explained away.
6. `node tools/checks/frozen.mjs --reviewed`.
7. `ls autobuild/reports/`: the review reports `TS9MS08.review.md` (covering TS9MS01 too),
   `TS9MS02.review.md` and `TS9MS03.review.md` exist and are not empty. A missing one: BLOCKED.

No browser suite is added by this track and `pnpm test:e2e` is not part of its acceptance (the track
session runs it at closing).

## Recording

- `docs/KPI_LOG.md`, one row each with step `TS9MS09` in the step column and the KPI id in the KPI
  column (`KM1`, `K1`, `K2`, `K5`, `K6`, `K7`; an older KM1 row of another track exists, so the step
  column tells them apart). The KM1 reading starts `<pairs> pairs, 0 differences` (plain digits),
  the note says "track TS9M" and gives the coverage line; K5 to K7 give the reading at the start commit
  829192a1 and "not worse" or "worse".
- The report lists, each on its own line starting with the label: `KM1:`, `Suites:` (each suite of
  step 3 with pass or fail and its time), `K1:`, `K2:`, `K5:`, `K6:`, `K7:`, `Frozen:`, `Reviews:`,
  and `For the chain session:` (anything outside the track that failed, with evidence, or "none").

## Done when

- The checks of this step exit 0 (they run the commands above again, `verify` included).
- `docs/KPI_LOG.md` has the six rows of step `TS9MS09`.
- The report has every label listed above.
- No file outside "Owns" changed.

## Out of scope

Repairs of any kind; documents other than `docs/KPI_LOG.md` (TS9MS07).
