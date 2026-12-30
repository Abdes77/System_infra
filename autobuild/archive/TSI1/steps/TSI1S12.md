# TSI1S12 · Measurements

## Outcome

One command measures what this part costs a run and what it survives, against real databases and killed processes. TSI2 and TSI3 add their parts to it.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md
- tools/kpi/automations-kernel.mjs (arguments, `--gate`, `--record --step`) and tools/kpi/lib.mjs (`record`, `writeReading`), tools/kpi/jobs.mjs lines 1 to 120 and jobs-worker.ts (a database of its own that is made and migrated, child processes that are killed), tools/kpi/test/automations-kernel.test.ts
- packages/server/src/automations/, packages/server/src/knowledge/automation-run.ts, packages/server-admin/src/automations/store.ts, packages/server-admin/src/procedures/automations.ts (what `switch` and `putBack` do)
- docs/KPI_LOG.md, the last ten lines (the form of a row)

## Owns

- tools/kpi/automations-server.mjs, tools/kpi/automations-server/** (`.ts` workers run with `node --import tsx`), tools/kpi/test/automations-server.test.ts

## Do not change

- Product code. A finding goes into the report; a target that is missed is said and never helped by a smaller measurement.

## Interfaces

`node tools/kpi/automations-server.mjs [--only KSI5|KSI11|KSI3 [--part pick|units]] [--gate] [--record --step <id>]`. Database `erp_automations_kpi`, made and migrated by the script as `jobs.mjs` does, dropped at the end and on SIGINT and SIGTERM; a hosted address is refused.
Without `--record` nothing is written; with it `autobuild/kpi.json` gets `KSI5-pick`, `KSI11`, `KSI3-units` and `docs/KPI_LOG.md` a row each. Made once, the database serves all three measurements of one call: first KSI5 with the machine to itself, then KSI11 beside KSI3. `--only` makes the 5,000 tenants only for KSI5. Set-up seconds and measuring seconds are printed apart.

- **KSI5, part `pick`**: 5,000 tenants, 10 automations with 20 versions each, 500 tenant switches. 5,000 picks through `withVersion` with an empty run, tenants and keys at random, 8 at once, after 200 to warm up; p50, p95 and p99 of the time until `run` is called. Target: p95 ≤ 10 ms. Said beside it: the same with cold contents, and the time of `putTotals`.
- **KSI11**: 1,000 times, one process changes something (put back, `freeze`, `base` for all, one automation, one tenant) and, after its commit, another process begins a run; it must run the version that holds then. Target: 0 of 1,000 differ. A run that began before the commit is not counted; the script proves the order by the database's clock.
- **KSI3, part `units`**: 500 kills (`SIGKILL`) spread evenly over the four points *picked*, *committed*, *totals*, *done*, and every run twice, over 20 tenants with the real tables and a small test automation whose act is a row of its own; then `automations.results` runs once. A tenth of the units began 20 to 170 days ago (their day is old, their run is new). The units and totals must equal what a count of the committed acts says, in 500 of 500.
  A killed process may carry several runs at different points (say how many), so that 500 kills of runs fit about a minute; at least 60 processes are really killed. A test seam of the child process, not of the product, holds a run at its point.
- Each part ends in about a minute; one that needs longer for a reliable number says why in the head of the file.
- Honesty: `--gate` exits 1 also when a part measured less than it says (fewer kills, picks or tenants), and prints what was measured.

## Done when

- `node tools/kpi/automations-server.mjs --gate` exits 0; the report has the readings of three such calls, with set-up and measuring seconds
- each of the three commands of the spec with `--only` works once
- a planted fault each makes the gate fail (try, undo, write it down): a state kept for a second between runs (KSI11), totals added instead of set (KSI3), a content fetched in every run on a slowed function (KSI5)
- `node autobuild/steps/tsi1-checks.mjs tests tools/kpi/test/automations-server.test.ts` passes: arguments, verdicts from made-up readings, the refusal of a short measurement; under 10 s, without the big database
- nothing is left behind: no database `erp_automations_kpi`, no child process, `git status` shows only your files
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

The full `pnpm verify` is not run in this step.

## For the reviewer

Do the numbers mean what they say: is the pick measured with the network and pool of the product, are kills spread over all four points and really at them, can KSI11 pass by luck? Run the whole call once yourself. A number that misses its target now is a fault of S03 or S06 that can still be repaired: say which, with the evidence, under `Plan changes needed:`.

## Out of scope

- The other parts of KSI3 and KSI5 (TSI2, TSI3); a suite in tools/accept/suites.json (its time budget is full: autobuild/CHAIN.md, "Room in the acceptance time budget").
