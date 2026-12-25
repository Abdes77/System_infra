# Hand-over of track T15I (invoices), chain C

Kept current with the pushed head: the account's usage may end at about 05:30 UTC on 25 December and comes back on Tuesday 29 December, 21:00 UTC. Another chain may go on from here. Last change: 25 December 2026, 08:15 UTC.
Branch `claude/final-build-t15i`. The rules are `autobuild/CHAIN.md` (a track session), `autobuild/CHAIN_C.md`, `autobuild/COORDINATION.md`. `autobuild/state.json` is the truth about the steps; this file says what it does not.

## Where the track stands

- Done and independently reviewed, 15 of 28: 05a, 02a, 06a, 01a, 04a, 11a, 11b, 16a, 05b, 02b, 01b, 05c, 14, 04, 08.
- In work: **merge 4** is made and pushed; its independent review (with the full verify) started at 08:15 UTC. The loop is paused (`node autobuild/ab.mjs resume` after the review). If `autobuild/reports/T15Imerge4.review.md` is missing, run the review again whole.
- Order after it: 06, 07, 09, 10, 12, 13, 15, 16, 16b, 17, 18, 19, 20.
- Reviews owed: merge 4. Every review runs the step's tests and plants faults of its own; one that was cut off runs again whole.

## Prepared, not built and not reviewed

In `autobuild/side/`: `t15i-side-<ID>.patch`, the lines for `docs/DECISIONS.md` in `side-<ID>.lines`, notes in `side-<ID>.handback.md`. They stack in this order: 06, 07, 09, 10, 13, 15, and 12 after the merge. Tested by their author only.

To use one: when `node autobuild/ab.mjs next` has issued the step as a build, `git apply --index --3way autobuild/side/t15i-side-<ID>.patch && git reset -q && cat autobuild/side/side-<ID>.lines >> docs/DECISIONS.md`, check that no file on the step's `protect` list changed, then start its builder: "read the draft line by line against the brief, repair, do not write anew". `gate.sh <next ID>` does the gate and this.
`side-PLAN-NOTES.handback.md` holds the orchestrator's running notes: read the parts on a step before it is issued.

## The next merges

**Merge 4** (T15D's e62ebe79c with main 2e056ed73) is in the branch; how it was made: `autobuild/side/merge4/handback.md`.

**Merge 5: main 8bd90d915 or later** (T15K, the repaired paging of the record store, chain D's intake-docs), at the latest in T15IS16. Not rehearsed. Conflicts expected against today's head, those of merge 4 among them: features.ts, api-contract contract.test.ts, db schema/tenant.ts, tenant-tables.ts, client-role.extras.json, tenant-rows.ts, tenant-tables.test.ts, records store/write.ts, server procedures/audit.ts, testing.ts, billing/support.ts, billing-stage/matrix.test.ts, tools/seed/index.mjs, contract-frozen.json, pnpm-lock.yaml, kpi.json, docs/acceptance/suites.json, the shared documents, and `autobuild/archive/T15K/**` (main's side).
- Everything of T15K: main's side. `finance.tax` stands last in features.ts; the hashes of tenancy.md and records.md in contract-frozen.json are main's; `packages/tax/src/starter.ts` is gone; tenant migrations 1500 to 1502 are main's.
- Run `packages/records/test/index-plan-statements.test.ts`: a record table may have no second index over all its rows.
- Afterwards our reads of invoice lines by `id` descending can be simplified (`autobuild/reports/record-store-list.finding.md`).

## Open points

- **Before "ready":** `RETAINED_ON_DELETION` is empty, so a deleted workspace would lose its posted invoices. T15IS17 takes all tables (order 655) (invoice, lines, tax rows, payments, `document_renders`, `period_locks`); its brief and the check `retention` say so.
- The automatic deletion asking `countPostedDocuments` is chain F's (order 655): `packages/server-admin/src/lifecycle/auto.ts` is not touched here.
- Orders 637 and 659 (chain F, part 53): the reader of the ordinary tax takes what is LEFT of a credited line, not its first amount; whoever hands an amount to packages/tax (`CalcLine`, `NexusTotal`) does the same. T15I has no such reader yet; T15IS09 (prepared) keeps what a credit note takes from an invoice. T15IS16 names the function that answers it for a line, or says that none exists.
- 06 and 09 count hidden lines and refuse a formula that is only computed on read (`value_not_stored`, `value_not_ready`), by their author's tests; their reviewers try both. 08's reviewer asks what `calculate` and the job do with such a formula.
- **T15IS06 and 09:** decided on 25 December: an optional `expectedTotal` in the posting, so that no total is posted that the person did not see (notes, 06:30). The patch of 06 has it, tested by its author; look in `side-T15IS09.handback.md` for 09.
- 08: the review tries to lose a saved line (`side-PLAN-NOTES.handback.md`, 24 December 23:10).
- Two faults of the shared record store are written up in `autobuild/reports/record-store-list.finding.md` and are repaired by the chain's batch, not here.
- 06, 07, 09, 10 and 12 each owe a row in `autobuild/FABLE_OWED.md`.
- At closing: remove `autobuild/side/` and this directory; the ready message as `autobuild/CHAIN_C.md` says it, with the points in the notes.

## To go on from a fresh clone

1. Read this file, then the notes. `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`.
2. `node autobuild/ab.mjs status`. A step in `build` with `autobuild/side/wip-<ID>.patch`: apply that patch (`git apply --index --3way`, `git reset -q`) and start its builder again with the brief; its report counts only when it was written after the last change.
3. A step in `review`: run the review again whole.

## The machine

The database clusters on ports 5434, 5435 and 5436 and the worktrees in the scratchpad were made by this track and hold nothing that is not on the branch. Rebuild `erp_test` before a full verify (`reset-db.sh <checkout> <port>`).
