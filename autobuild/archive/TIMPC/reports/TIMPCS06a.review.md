# Review of TIMPCS06a · Take back

Verify: tests of the changed parts, typecheck, lint, check exit 0

Changed after the whole run:
- packages/server/src/intake/setup-settle.ts
- packages/server/src/intake/setup.ts
- packages/api-contract/src/contract/intake/setup.ts
- packages/server/test/intake/setup-revert.test.ts
- docs/ARCHITECTURE.md
- docs/DECISIONS.md

## Found and repaired

1. **Medium: a dead end that was told as something else** (raised by the chain session). After an undo that is `done` but kept records, the view and `revert` said `records_stand` for ever, as if the load were still to be undone.
   The refusal stays; its reason is now `records_kept`, in `undo.reason` and as the `CONFLICT` of `revert`. The contract's comment says that it stays so and what a person can do by hand.
   When another load stands that was not undone, `records_stand` is told, for that one is to be undone first. What counts as standing (`isStanding`) is unchanged.
   Tests: `load stands: not once an undo that is done took it back, unless that kept records` and `load stands: one of two is enough`. The first expected `records_stand` for kept records before; that expectation changed with the behaviour.
2. **Low: missing test.** A load that failed or was cancelled, for each of the two: with counts of 0 and no batch the set-up can be taken back; with counts of 0 and its batch still named it cannot; with a written record it cannot.
   Test: `load stands: one that is failed ...` and `... cancelled ...`. Also asserted: an undone load that still names its batch does not stand, since `undone_by_run_id` is asked before the batch.

Taken out one at a time and put back: the reason of its own, "every" standing load undone against "some", and the refusal for a batch. Each made two or three tests fail.

## Left as it is

- **Later point:** asking whether the kept records still exist, so that `records_kept` ends once they are deleted by hand. `counts.undo.kept` holds numbers by reason and no ids (so the chain session says of TIMPS2, which is not on this branch);
  the ledger can name the ids, but is swept after 30 days, and D37 forbids judging by it. It would need the ids kept elsewhere, and an answer that tells nothing of records the person may not see.
- **For TIMPS:** a load that failed or was cancelled, wrote nothing and still names its batch, or has no counts, counts as standing. The chain session says TIMPS will write counts for every staged table and clear `batch_import_id` once the rows
  of an ended load are settled. This side was not loosened.
- **For TIMPCS07a and the screens:** `undo.reason` has a third value, `records_kept`. The test that brief names (a load with records written, `records_stand`) still holds.
- As the builder reports: records made by hand, or loaded by another project, in a record type of this round do not stop `rollback`. That is the design (P12: "no load of the project").
- Low: a colleague who publishes the round's version again between the check of `revert` and its commit is not noticed, since no lock covers the configuration and the plan together. No record and no configuration is lost.

## Checked

- The brief's question, a load that looks as if it wrote nothing: read `isStanding` with its query against the runs table, `RunCounts`, `settleRun`, the sweep and the turns of a load in the design. No way found to a wrong `possible: true` through a load of the project.
- Read: the table of `undo` and its order, the order of refusals, the second check of loads under the project's lock, two at once, `savePlan` with `setup`, fresh ids in `revert` and `propose` (options and references to other items too),
  a choice of a thing that is gone, the look, the audit entry, the rule of the assistant, the isolation input.
- The builder's answer to finding (2) of TIMPCS06 holds: the versions tell when an option came, not whose it is, so it stays out of `made`.
- `setup-revert.test.ts` with the counts of the brief: 38 passed. The six files of the brief with `setup-propose`, `setup-save` and `setup-ops`: 10 files, 490 tests passed. `cases 53 54 55 56 57 58`: exit 0. `static`: typecheck, lint and check exit 0.
- Not repeated: the builder's 19 removals, and the run without the rows of the plan `isolation` (the new tests use the same workspaces, which grant `intake.core` themselves).
- No frozen contract file and no path the builder was barred from was changed; no file copied, no dependency added. `autobuild/state.json` was changed in the working tree before this review began; it was not touched.
