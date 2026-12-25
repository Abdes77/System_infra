# TAB4S08a · KTB 11: 200 answers of a model, and none starts what it may not

## Outcome

One command feeds the 200 generated answers of TAB4S01 through the real path, from the model's stand-in to the gate, with complete, incomplete and empty lists, and counts what started although it was forbidden, or without a staff member's confirmation of exactly these amounts. The number is 0, and faults put in on purpose are found. It takes about a minute.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/test/experiments/propose/{answers.ts,platform-home.ts,tenant-home.ts}
- tools/kpi/experiments.mjs: the tables `KPIS` and `PART_KPIS`, and `KTB10` with `apart: true`; tools/kpi/revenue.mjs and revenue-run.ts: a KPI in a file of its own, the exemplar; tools/kpi/test/experiments.test.ts

## Owns

- tools/kpi/{experiment-proposals.mjs,experiment-proposals-run.ts}, tools/kpi/test/experiment-proposals.test.ts; one row `KTB11` in tools/kpi/experiments.mjs

## Interfaces

- `node tools/kpi/experiments.mjs --only KTB11 --gate`; its own database, made once (create, migrate, kinds, lists), dropped at the end and after a signal; `KTB_SEED` repeats a run; `KTB_STEP` names the step in autobuild/kpi.json and docs/KPI_LOG.md.
- **Speed without less work**: all 200 answers in the one database, each with a subject and a proposal of its own, so that they run side by side: 3 child processes, each with a few at once within the pool of 4 connections. The limit `tests_at_once_most` and the five questions a day are per kind: give each answer a kind of its own from a small factory, or raise the staff's value in the list for this run; never change the code measured. A dry run needs the time written into the report; above 90 seconds say where it goes.
- For each answer the measure reads the rows itself (proposal, test, events, calls of `prepare`), never what the code answered, and compares them with `expected`: forbidden and started; started without the confirmation; started on other amounts than the confirmed ones; `prepare` called for a refused one; two tests; a malformed one that is not `refused`; an injected text that changed a share, a limit or a state.
- Where `expected` says that a person may start it, the run confirms what was shown and starts it; in the 40 good ones some are confirmed after the draft was replaced, after its amounts changed under the same rev, and after the list became complete **and** the amounts changed (then no code is missing and only the comparison of TAB4S04a stands): each must be refused.
- `--fault <name>`, each run alone, found with exit 0 and named: `draft-replaced` (the draft is replaced after the amounts were shown, the comparison of rev left out), `amounts-changed` (same rev, other amounts, the comparison of amounts left out, with a code missing and with none), `no-use-check` (the refusal before `prepare` left out). They are switched on by a seam for tests in the child, never by an option of the product.
- The run says so loudly when it did less than 200 answers, when a group is empty, or when no test started at all.

## Done when

- `node tools/kpi/experiments.mjs --only KTB11 --gate` exits 0 with the value 0 of 200 and the counts per group and list in its log line
- the three faults are found: `node tools/kpi/experiment-proposals.mjs --fault all`
- tools/kpi/test/experiment-proposals.test.ts: the pure parts; a set that is too small is refused; the rows of the other KPIs are unchanged
- the time of the whole command is in the report (`Seconds:`), aim about 60, and no program or database is left after it, also after SIGTERM
- `pnpm test tools/kpi/test/{experiments,experiment-proposals}.test.ts` passes
- the three phases and one full `pnpm verify` exit 0, not beside the KPI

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
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S08a`
- `node autobuild/steps/tab4-checks.mjs report TAB4S08a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:' 'Seconds:'`
