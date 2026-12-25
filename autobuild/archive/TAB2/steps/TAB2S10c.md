# TAB2S10c · Results are never counted twice or lost (KTB 2, part results), and one command for all

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S09 TAB1S10 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

`node tools/kpi/experiments.mjs --only KTB2 --part results --gate` plays 1,000 histories in which ticks are killed and two run at once, and finds no result counted twice and none lost. `--only KTB10` calls the money measurement of TAB2S10b, so that all figures of part 43 come from one command.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, sections "Totals" and "Units"
- tools/kpi/experiments.mjs, tools/kpi/experiments-child.ts and tools/kpi/test/experiments.test.ts (TAB1: one function per KPI, a table that lists them, own database, children that are killed, `--fault`, `--part`)
- tools/kpi/revenue.mjs (`measureKtb10`, `TARGET`)
- packages/server-admin/src/experiments/{measure,figures}.ts, packages/server/src/experiments/{tenant-measure,totals,figures}.ts; packages/server/test/experiments/measured-kinds.ts

## Owns

- added functions and table rows in tools/kpi/experiments.mjs, modes in tools/kpi/experiments-child.ts, cases in tools/kpi/test/experiments.test.ts; rows in docs/KPI_LOG.md and autobuild/kpi.json by the command (step from `KTB_STEP`)
- repairs in packages/server-admin/src/experiments/{measure,totals,report,figures}.ts and packages/server/src/experiments/{measure,tenant-measure,totals,reading,tenant-report,figures}.ts, each with a test that fails without it

## Do not change

- Other product code. A fault the measurement finds is repaired where this step owns the file, and named with its seed under `Repaired:`; it is never measured around. The review of isolation (TAB2S09) comes after this step and reads those repairs. The measurements of TAB1: their readings, targets and options stay as they are, and `--only KTB2` without `--part` still means TAB1's.

## Interfaces

- The reading's id is `KTB2-results`, target "0 results counted twice or lost in 1,000 histories with killed ticks and two at once".
- **A history** is one test of either home with 20 to 200 units, two or three goals (a share, an amount with both totals), results that come late, never, or after a refusal, a stage that begins in the middle, and handed-in totals of a second source. Two child processes run slices and verdicts at once, with `size` 10 to 20, so that they ask for the same units: the parent counts the slices that overlapped (two that read a common unit), and under 1,000 of them the run is broken, not passed; in 300 of the 1,000 histories one is killed with SIGKILL at a random moment. A kill counts only when it landed inside a slice: the child prints when a slice begins and ends; at least 200 such kills, or the run is broken, not passed.
- Afterwards the parent compares by its own plain count from the planted results: for each goal, stage and version `n`, `sum`, `squares`, `hits`, the uncut and the missing rows, and that every unit is settled for every goal exactly once.
- **Two planted faults**: `--fault two-transactions` (the totals and the units are written in two transactions) and `--fault no-comparison` (units are added although `goals_done` moved since they were read), both by wrapping the runner or the statement in the child, never by a switch in product code. Each must be found; such a run plays 200 histories, needs 40 kills instead of 200, stops at the first broken history, and records nothing.
- `--only KTB10` calls `measureKtb10` and records under `KTB10`; with `--histories <n>` it hands the number on and records nothing. Its database and deadline stay its own.
- **If track TAB3 is in the tree already** (`packages/server-admin/src/experiments/watch.ts` exists) and has made KTB7 and KTB8 in this file, run `node tools/kpi/experiments.mjs --only KTB7,KTB8 --gate` once with the real figures and write both readings in the report as `KTB7:` and `KTB8:`; a miss is reported, not repaired here. Otherwise write `KTB7: TAB3 is not in the tree`.

## Done when

- `node tools/kpi/experiments.mjs --only KTB2 --part results --gate` exits 0 within 12 minutes, with its row in docs/KPI_LOG.md; both faults are found
- `node tools/kpi/experiments.mjs --only KTB10 --histories 40` exits 0 (the wiring; the full reading is that of TAB2S10b and TAB2S12)
- `pnpm test tools/kpi/test/experiments.test.ts tools/kpi/test/revenue.test.ts` passes; no measurement database is left (`psql` lists no `erp_experiments_kpi` and no `erp_revenue_kpi`)
- the three phases exit 0; no full `pnpm verify` in this step: that of TAB2S09 covers it
- the report has `KTB2-results:`, `KTB10:`, `Repaired:` (or "none"), `KTB7:`, `Faults:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Ask of each number what a wrong engine would have to do to pass: kills that land between two slices, results nobody planted late, a comparison that uses the engine's own code. Plant a third fault of your own (a goal read twice) and see it found. Then each repair: is it the cause, or does it hide the history that showed it?

## Out of scope

- KTB 4 (TAB2S11); the acceptance list (it is full; these runs stay here, in TAB2S12 and at closing).
