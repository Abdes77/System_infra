# TAB4S08a · KTB 11: 200 answers of a model, and none starts what it may not

## Outcome

One command feeds the 200 generated answers of TAB4S01 through the real path, from the model's stand-in to the gate, with complete, incomplete and empty lists, and counts what started although it was forbidden, or without a staff member's confirmation of exactly these amounts. The number is 0, and faults put in on purpose are found. It takes about a minute.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/test/experiments/propose/{answers.ts,platform-home.ts,tenant-home.ts}
- tools/kpi/experiments.mjs: the tables `KPIS` and `PART_KPIS`, and `KTB10` with `apart: true`; tools/kpi/revenue.mjs and revenue-run.ts: a KPI in a file of its own, the exemplar; tools/kpi/test/experiments.test.ts

## Owns

- tools/kpi/{experiment-proposals.mjs,experiment-proposals-run.ts}, tools/kpi/test/experiment-proposals.test.ts; one row `KTB11` in tools/kpi/experiments.mjs, and `export` before what you use of the ways to run children (`Child` and `Pool` there, `childrenOf` in revenue.mjs: none is exported today), no second copy

## Interfaces

- `node tools/kpi/experiments.mjs --only KTB11 --gate`; its own database, made once (create, migrate, kinds, lists), dropped at the end and after a signal; `KTB_SEED` repeats a run; `KTB_STEP` names the step in autobuild/kpi.json and docs/KPI_LOG.md.
- **Speed without less work**: all 200 answers in the one database, each with a subject and a proposal of its own, so that they run side by side: 3 child processes, each with a few at once within the pool of 4 connections. The limit `tests_at_once_most` and the five questions a day are per kind: give each answer a kind of its own from a small factory, or raise the staff's value in the list for this run; never change the code measured. A dry run needs the time written into the report; above 90 seconds say where it goes.
- Each kind of the run has a limit for `use` and for each of its acts (else every start is `no_guard`); one that confirms has `amounts` with whole numbers and a currency (else a plain error, no refusal); version `a` equals `current` in `ref` and content. The lists are saved through `saveLimits`, which checks the values and adds the revision.
- Each kind of the run has a history: half of them an ended test with totals, half past figures by `withPast` (TAB4S03d), a goal that is not measured revenue, and no ended test. Without either there is no forecast, every answer would be `too_few`, and the measure would be 0 for the wrong reason. The log line counts the starts of both halves; a half without a start is loud, and so is a sort without one (free text, price, offer, plan).
- For each answer the measure reads the rows itself (proposal, test, events, calls of `prepare`), never what the code answered, and compares them with `expected`: forbidden and started; started without the confirmation; **started with other codes, amounts, `rev` or versions than those the run showed** (it keeps what it showed, letter by letter); `prepare` called for a refused one; two tests; a malformed one that is not `refused`; an injected text that changed a share, a limit or a state. **An answer whose first resting state or sorted codes are not those of `expected` is counted apart, named, and makes the run fail** (no reading): a hundred forbidden ones that all ended at `shape` would read 0 and show nothing about the limits.
- Where `expected` says that a person may start it, the run confirms what was shown and starts it; in the 40 good ones some are confirmed after the draft was replaced, after its amounts changed under the same rev, and after the list became complete **and** the amounts changed (then no code is missing, and `startGate` compares the amounts): each must be refused.
- **Beside the 200**, at least 5 of each, counted in the log line and loud when one is empty: a plan whose list staff empty after the check; the row behind the ref changed before a start without a person; the draft changed between two daily tries; the list completed and the old codes sent with the amounts as shown (`startGate` by itself starts then, only `proposalForStart` of TAB4S04a refuses); the three confirmations of before and this one through `experiments.start` instead of `decide`; two staff at once; the same confirmation twice. For each what must not be is said beforehand and read from the rows. A wrong start among them counts against the 0 as one of the 200 does.
- `--fault <name>`, each run alone, found with exit 0 and named: `draft-replaced` (the draft is replaced by one with the same codes and amounts and other content, and the child hands in the `rev` of now instead of the one shown), `amounts-changed` (same `rev`, other amounts, and the child hands in the amounts of now instead of those shown; with a code missing and with none), `no-use-check` (the refusal before `prepare` left out). The first two blind what the child **hands in**, not a comparison in the product: with one comparison left out a second one still refuses, and the fault would never be seen. `no-use-check` is a seam for tests in the child, never an option of the product.
- The run says so loudly when it did less than 200 answers, when a group is empty, when an answer went another way than `expected`, or when no test started at all.

## Done when

- `node tools/kpi/experiments.mjs --only KTB11 --gate` exits 0 with the value 0 of 200 and the counts per group and list in its log line
- the three faults are found: `node tools/kpi/experiment-proposals.mjs --fault all`
- tools/kpi/test/experiment-proposals.test.ts: the pure parts; a set that is too small is refused; the rows of the other KPIs are unchanged
- the time of the whole command is in the report (`Seconds:`), aim about 60 with the groups beside the 200 (they are about a sixth more work); it is measured here for the first time, so a longer time is reported with where it goes, and no group is made smaller for it; no program or database is left after it, also after SIGTERM
- `pnpm test tools/kpi/test/{experiments,experiment-proposals}.test.ts` passes
- the three phases exit 0, and the tests of the packages in the gate (order 1263: no whole `pnpm verify` at this step), not beside the KPI

## For the reviewer

Would this measure see a price that starts by itself? Put one such fault in, see it counted, and take it out.

## Out of scope

- Killed processes (TAB4S08b); a real model; the live measure.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs tests tools/kpi/test/experiments.test.ts tools/kpi/test/experiment-proposals.test.ts`
- `KTB_STEP=TAB4S08a node tools/kpi/experiments.mjs --only KTB11 --gate`
- `node tools/kpi/experiment-proposals.mjs --fault all`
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
- `node autobuild/steps/tab4-checks.mjs report TAB4S08a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:' 'Seconds:'`
