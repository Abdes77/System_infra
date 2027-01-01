STATUS: DONE

Verify: github

## Done when

1. `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-revert.test.ts 28 'undo:>=6' 'undo look:>=2' 'rolled back:>=3' 'load stands:>=5' 'revert:>=6' 'revert again:' 'fresh ids:' 'audit:'`:
   `36 tests passed`, `timpc-checks tests ok`, exit 0.
2. Without the plan's rows: the 117 rows of the plan `isolation` deleted from `platform.plan_features` in `erp_test`, the file run alone: `Tests 36 passed (36)`; the 117 rows put back and counted (117).
   The database itself was the one in use, not a newly made one.
3. The named tests are there. All set-ups go through the real `propose`, `save`, `ops`, `builder.draftApply`, `builder.publish`, `settle`, `builder.rollback` and `revert`; the runs of a load are rows, since no job makes them yet.
   The sweep is the real `runIntakeSweep`, 31 days ahead.
4. `node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58`: `timpc-checks cases ok`, exit 0.
5. The six files of the brief with `setup-propose`, `setup-save` and `setup-ops` in the same run: `Test Files 9 passed (9)`, `Tests 452 passed (452)`.
6. `node autobuild/steps/timpc-checks.mjs static`, once, last: typecheck, lint and check exit 0, `static ok`.

Checks taken out one at a time (19), the file run, put back. 18 made a named test fail: the load refusal, the same under the lock, `still_published`, `run_active`, the revision, fresh ids in `revert` and in `propose`, a new id
followed by who uses it, two at once, an undo that failed, one of another project, a run at work, an uncounted batch, counts without a table, kept records, the published version, the look, the load in the view. The 19th, dropping a
choice of a thing that is gone, made none fail at first: for fields the matching does it already. For record types it does not; the test now uses those, and fails without the check. `project_closed` has a test, but was not taken out.

## What was built

- `setup-settle.ts` (pure): `undoOf` (the table of the brief), `stillLive`, `isStanding`, `idsOf`. `lacksAll` went: `stillLive` answers the same.
- `setup.ts`: `revertSetup`; `undo` in every view (`get`, `propose`, `save`); `withFreshIds` made general and used by all three callers (its old rule for `id_taken` is `withoutTakenIds`); `propose` gives fresh ids to what `made` names and is not live.
- The procedure, the contract with what a client does, the assistant's rule, the isolation input (with the preparation it needs), the row in `docs/ARCHITECTURE.md`, four lines in `docs/DECISIONS.md`.

## The two findings of TIMPCS06

1. `withFreshIds` is used, no second one was written.
2. The published versions do not tell which options were the round's. `base_version` against `published_version` tells that an option came with that version, not whose it is: a proposal takes over the id of an option that a person added by
   hand under the same name, and then both cases look the same. So such options stay out of `made`; the contract's comment says so and a test holds it (`undo: an option is never guessed ...`). The same is true of the look.
   What it means: after "publish, propose again, settle" `builder.rollback` still takes them away when the round made something else too; where only such options or the look were made, `next` is `revert` at once and they stay.

Deviations:
- "A load stands" is stricter than the brief in three cases, each of which would have been a wrong `possible: true`:
  - a run that is queued, running or paused, whatever its counts say;
  - a run that is over but still names a batch (`batch_import_id`): after a cut or a restore `settleRun` records what was written and does not touch the counts, so they can say 0 while records exist;
  - an undo that is `done` but kept records (`counts.undo.kept` with a reason other than `gone`). The brief's words count it as undone; its outcome ("never while imported records hold on to it") does not.
- `counts.objects` without any table counts as standing: it says nothing of any table.
- `project_closed` and `project_removing` come after `nothing_settled` and before `version`; the brief's order names neither.

For the reviewer and later steps:
- Only loads of the same project count, as in the design (P12). Records that a person made by hand, or that another project loaded into a record type this round made, do not stop `rollback`.
- A load that was cancelled before it counted anything (`counts` is `{}`) stands for ever by the brief's rule, and TIMPS2's undo would answer `nothing_to_undo`. TIMPS should write counts of 0 when such a run ends.
- An undo that kept records leaves `records_stand` for ever, also when the person deletes those records by hand afterwards.

Rule 14: nothing looked for: all of it is specific to this platform (set-up rows, configuration versions, runs). No file copied, no dependency added.

Skipped: none

`autobuild/state.json` was changed in the working tree before this step began; it was not touched.
