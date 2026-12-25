# Hand-over of track T15I (invoices), chain C

Kept current with the pushed head: the account's usage may end at about 05:30 UTC on 25 December and comes back on Tuesday 29 December, 21:00 UTC. Another chain may go on from here. Last change: 25 December 2026, 04:15 UTC.
Branch `claude/final-build-t15i`. The rules are `autobuild/CHAIN.md` (a track session), `autobuild/CHAIN_C.md`, `autobuild/COORDINATION.md`. `autobuild/state.json` is the truth about the steps; this file says what it does not.

## Where the track stands

- Done and independently reviewed, 14 of 28: 05a, 02a, 06a, 01a, 04a, 11a, 11b, 16a, 05b, 02b, 01b, 05c, 14, 04.
- In work: **T15IS08** (draft totals), build, attempt 1, issued 01:34 UTC. It started from a prepared patch. Its uncommitted work is `autobuild/side/wip-T15IS08.patch`, against the branch head without `autobuild/`.
- Order after it: merge 4, 06, 07, 09, 10, 12, 13, 15, 16, 16b, 17, 18, 19, 20.
- Reviews owed: T15IS08 (after its build), merge 4. Every review runs the step's tests and plants faults of its own; one that was cut off runs again whole.

## Prepared, not built and not reviewed

In `autobuild/side/`: `t15i-side-<ID>.patch`, the lines for `docs/DECISIONS.md` in `side-<ID>.lines`, notes in `side-<ID>.handback.md`. They stack in this order: 08, 06, 07, 09, 10, 13, 15, and 12 after the merge. Tested by their author only.

To use one: when `node autobuild/ab.mjs next` has issued the step as a build, `git apply --index --3way autobuild/side/t15i-side-<ID>.patch && git reset -q && cat autobuild/side/side-<ID>.lines >> docs/DECISIONS.md`, check that no file on the step's `protect` list changed, then start its builder: "read the draft line by line against the brief, repair, do not write anew". `gate.sh <next ID>` does the gate and this.
`side-PLAN-NOTES.handback.md` holds the orchestrator's running notes: read the parts on a step before it is issued.

## Merge 4 (main, through T15D)

- Take T15D's e62ebe79c: it holds main 2e056ed73 with the VAT rule of pull request 201; T15D reported its full verify and independent review done.
- Rehearsal: `autobuild/side/merge4/`, `repeat.sh <our head> <their head>` once finished. Before T15IS06, so that its tax tests stand on rule 4. Then our own independent review.
- The merge after it (main d4c2ca2bc or later: T15K and the repaired paging of the record store) has its own rules: notes, 25 December 04:10.
- To change with it: the Needs of `autobuild/steps/T15IS16b.md` (201 comes through main, no branch of its own) and its line in `docs/DECISIONS.md`.

## Open points

- **Before "ready":** `RETAINED_ON_DELETION` is empty, so a deleted workspace would lose its posted invoices. T15IS17 takes all tables (order 655) (invoice, lines, tax rows, payments, `document_renders`, `period_locks`); its brief still names only the payments and must be widened (notes, 25 December 02:30).
- The automatic deletion asking `countPostedDocuments` is chain F's (order 655): `packages/server-admin/src/lifecycle/auto.ts` is not touched here.
- Order 637 (chain F, part 53): the reader of the ordinary tax takes what is LEFT of a credited line, not its first amount. T15I has no such reader yet; T15IS09 (prepared) keeps what a credit note takes from an invoice. T15IS16 names the function that answers it for a line, or says that none exists.
- 06 and 09 count hidden lines and refuse a formula that is only computed on read (`value_not_stored`, `value_not_ready`), by their author's tests; their reviewers try both. 08's reviewer asks what `calculate` and the job do with such a formula.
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
