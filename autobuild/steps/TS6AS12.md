# TS6AS12 · Acceptance: run and record

## Outcome

The track's acceptance is measured and written down, from the files: the commands of
`autobuild/CHAIN.md` "A track is finished when" and the KPI table of autobuild/SPEC.md, through
`pnpm accept:run` with the track's own suites added to `tools/accept/suites.json`. This step has
no review and **repairs nothing**: a failing suite fails the gate, and the run goes to the rescue.
Never change product code, a test or a tool.

1. **Suites.** Add two entries to `tools/accept/suites.json`: `hosting` with `"step":
   "TS6AS10"` and `registry` with `"step": "TS6AS09"` (never TS6AS12: `pnpm accept:run` marks a
   suite "not built" unless its step is done in autobuild/state.json, so a suite of this very step
   would always fail the strict run; TS6AS10 writes the last hosting cases, TS6AS09 the last
   registry test). `hosting`: `pnpm
   test packages/db/test/hosting packages/server/test/isolation/hosting.test.ts` (KDB1, KDB2, the
   API cases) and `registry`: `pnpm test packages/db/test/registry tools/db/databases.test.ts
   packages/db/test/migrate/identity.test.ts` (KDB10, sealing, placement, the sealed path).
   `test:split` exists. Measure each new suite's wall time; its timeout is at least 1.5 times that.
2. **Room in the time budget** (CHAIN.md "Room in the acceptance time budget"): the sum with the
   extras is at its cap of 16,200 s. Lower the timeouts of suites that run far under theirs by at
   least what the new suites take (the `S09x:check` extras run `pnpm check`, about a minute
   against 200 s each). Re-measure `test:split` too: if its wall time is above its timeout / 1.5,
   take room for it the same way; the same for `kpi:k1` and `kpi:k4` (re-measure both, keep each
   timeout at least 1.5 times its wall time). Measure only the new suites, `test:split`,
   `kpi:k1`, `kpi:k4` and the suites whose timeouts you lower; keep every new timeout at least 1.5 times its measured wall time; put the
   measurements in the report and one line in docs/DECISIONS.md. Never raise a cap, never drop a
   suite, never change `minPassed`. The strict run of item 4 is bounded by the gate at 6,500 s.
3. **Track KPIs in docs/KPI_LOG.md**, one row each (date, `TS6AS12`, id, reading, note): `KDB1`
   (statements per read and write transaction: the pinned counts, 0 more), `KDB2` (states × roles
   × read/write cases passed, of how many), `KDB10` (credentials found in output: 0; commands and
   calls scanned), and the split run.
4. **Strict run** (the gate runs it after the probes): `pnpm accept:run --only
   hosting,registry,test:split,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e
   --strict`, then `node tools/accept/run.mjs --floor`. It runs well over an hour: start it in the
   background and wait for it.
5. **Not worse than at the start**: keep a copy of autobuild/kpi.json before your runs; run `pnpm
   accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` once (`node tools/kpi/k3-ready.mjs` before and
   after: a K3 reading without a ready record index is "not measured"); compare each reading with
   main's. For a KPI you could not measure, copy main's entry back into autobuild/kpi.json and say
   so. A reading worse than main's is reported plainly (the gate fails only on the strict run).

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

- `pnpm verify` exits 0
- `node autobuild/steps/ts6a-checks.mjs suites` exits 0
- `node tools/checks/kpi-log.mjs KDB1`, `KDB2`, `KDB10` each exit 0
- `node autobuild/steps/ts6a-checks.mjs cases` and `testtime` exit 0 (on the gate's verify report)
- the strict run of item 4 exits 0 and `node tools/accept/run.mjs --floor` exits 0
- the report gives every reading of the spec's KPI table with target and verdict, K3 and K5 to K7 against main's readings, and the timeouts measured and changed

## Out of scope

Repairs of any kind (a failure goes to the rescue); the documents and the build report section
(TS6AS13).
