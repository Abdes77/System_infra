# TAB4S08b · Killed at any moment, and nothing leaks

## Outcome

200 histories in which a process is killed while it proposes show no question asked twice, no version made twice and no test started twice. The whole list of attacks passes on the finished code, those with a form for a tenant in both, and the isolation and permission measures of the platform hold with this track in it.

## Read

- autobuild/steps/TAB4-common.md; tools/kpi/{experiment-proposals.mjs,experiment-proposals-run.ts}
- tools/kpi/experiments-child.ts: how two processes and SIGKILL are played; packages/server-admin/src/experiments/propose/{runner,enter,store,tenant-store}.ts

## Owns

- the part `kills` in tools/kpi/experiment-proposals.mjs and its run file; one row `KTB11-kills` in `PART_KPIS`, `parts: ['kills']` in the row of KTB11 (`parseArgs` refuses the part without it); packages/server-admin/test/experiments/propose/marks.test.ts; repairs in propose/ that a history shows to be needed, each with its case and named under `Changed after the required review:` (the track session has that difference read)

## Interfaces

- `node tools/kpi/experiments.mjs --only KTB11 --part kills --gate`: 200 histories, 140 of the platform, 60 of tenants. In each a child is killed with SIGKILL at a point drawn from: before the question, during it, after the answer, after the save, after `prepare`, after the draft, during the start, after the start, during the first call of staff for a `too_few` proposal, after a refused start before the proposal is `waits`; for tenants also between the two databases, and after the draft before its `test_id` (half of these are declined before anybody goes on). In one history of four the clock goes on by a day once. Then two other processes go on at once, with the clock past the lease, until nothing moves. At rest are: an end state; `waits` with its test in `draft`; `too_few` where staff were not to call. For a `written` one with `enter_after` the clock goes past it and the passes go on; `asking`, `due` and `written` after that are wrong.
- Counted from the rows and from the stand-ins for the model and for `prepare`, which write to a table of their own and so outlive the kill: questions per history (its home and subject) above 1, not per proposal: a tenant's row is written only in `begin`, so a second question can come with a second row, and a day later `mayAsk` still says no; versions made per proposal above 1; tests per proposal above 1; a proposal that is not at rest; a dollar not counted; a start twice; a running test of a declined proposal.
- One database, histories side by side in 3 processes, each history with its own subject; aim about 60 seconds for all 200. A kill ends only the child it is meant for.
- Faults on purpose: `asked-before-row` (the row says `asking` only after the question), `no-key` (`prepare` without the id), `no-test-key` (the draft made without the proposal's id as its `key`, so the next process makes a second one) and `start-again` (whoever goes on after a start whose answer was lost makes and starts the test anew instead of reading the proposal). All four are found, and one that exists in both homes is found in both, counted apart. **`--fault all` now runs seven faults**, the three of TAB4S08a and these, prints each name with what it found, and exits 1 when fewer than seven ran or one was not found. A fault's run may take fewer histories than 200, as long as each point it needs is in it.
- marks.test.ts, the KPI "planted marks": two tenants with marks in names of companies, records, people and messages; all kinds of the platform that a test can register, each with earlier results; every recorded request is searched. The number is 0; a kind made to leak is found.

## Done when

- `node tools/kpi/experiments.mjs --only KTB11 --part kills --gate` exits 0 with 0 of 200, every point reached at least 15 times (drawn so that it is), all four faults found
- all 20 attacks of the common page, and the forms for a tenant of 5, 6, 9 and 11, pass in one run together with marks.test.ts, which has at least two tests: the kinds that are clean and one made to leak
- `Changed after the required review: <files, or none>` is in the report
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0
- the time of the kills run is in the report (`Seconds:`)
- the three phases exit 0, and the tests of the packages in the gate (order 1263: no whole `pnpm verify` at this step), not beside a KPI

## For the reviewer

Is a kill point missing at which something outside our own database has happened already? Are the stand-ins' tables written before the kill can strike?

## Out of scope

- New features, raising a limit, the acceptance record.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `KTB_STEP=TAB4S08b node tools/kpi/experiments.mjs --only KTB11 --part kills --gate`
- `node tools/kpi/experiment-proposals.mjs --fault all`
- `node autobuild/steps/tab4-checks.mjs tests --attacks '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,5t,6t,9t,11t' --count '2:packages/server-admin/test/experiments/propose/marks.test.ts' packages/server-admin/test/experiments/propose packages/server/test/experiments/propose packages/db/test/experiment-proposals-tables.test.ts`
- `pnpm kpi:k1 --gate`
- `pnpm kpi:k2 --gate`
- `pnpm test packages/server --shard=1/6`
- `pnpm test packages/server --shard=2/6`
- `pnpm test packages/server --shard=3/6`
- `pnpm test packages/server --shard=4/6`
- `pnpm test packages/server --shard=5/6`
- `pnpm test packages/server --shard=6/6`
- `pnpm test packages/server-admin --shard=1/2`
- `pnpm test packages/server-admin --shard=2/2`
- `pnpm test apps packages/experiment-rules packages/api-contract-admin`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs report TAB4S08b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:' 'Seconds:' 'Changed after the required review:'`
