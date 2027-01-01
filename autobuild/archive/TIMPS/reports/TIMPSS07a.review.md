# TIMPSS07a review: An import stays silent, and a person's own change does not

One problem found and fixed. No frozen contract file, no attack case and no file outside "Owns" was changed.

## Found and changed

1. **Low, correctness (rest of TIMPS1-F3).** A **delete** made with the command id of a `handed` row was marked as the import's, although an import only creates and changes. So a delete by the project's owner with the id of a row that was never written (an update, or a row without an import) stayed quiet: no workflow, no `record.deleted` call. `importMarkOf` (`packages/server/src/intake/mark.ts`) now also asks `writtenBy` of `@erp/records` for a row found by `command_id`; that leaves removals out. Rows found by `undo_command_id` are as before, since undo does delete. The price is one more read by primary key, only when the ledger holds the id. New test in `mark.test.ts`, red before the change: "TIMPS1-F3: a delete is never the write of a row handed over, only of an undo".

## What stays of F3, for S13a

The project's owner, and nobody else, can still make one **create or change** quiet: the first one with the id of a ledger row the import never wrote. The history cannot tell it from the import's own write. I agree with the builder that this can stay: the same person may run a silent import of the same record. No line for `docs/DECISIONS.md` was added; to the builder's line belongs: "and never a delete, unless the id is that of an undo".

## Faults planted

One at a time, each removed again. Run against `mark.test.ts`, `fanout.test.ts`, `isolation/intake.test.ts` and `workflows/triggers.test.ts`.

| Fault | Tests that saw it |
| --- | --- |
| brief: `isQuiet` asked after the delivery is written | 4 in `fanout.test.ts`, among them "queues and holds nothing by default …" |
| brief: the mark by record id alone | 18, in `mark.test.ts`, `fanout.test.ts` and cases 8 and 9 |
| brief: the question asked for every topic | "a module's own event about an imported record goes out …" |
| `isQuiet` asked for `workflows` | "queues and holds nothing by default …" |
| the history not asked | 4: a later use of an id (both files), somebody else's write, the delete |
| the user of the write not asked | 2: "marks the first write of the owner …", "the write of somebody else …" |
| the rule for `mode: 'create'` left out | "what a batch of new rows handed over marks version 1 alone …" |
| the rule for deletes left out | the new test |
| the rule for deletes used for undo too | 3, among them the KIMP17 case and "queues a person's later change …" |

## Checked by reading

- `webhooks.fanout` asks after `wantedBy` and before its commit, for `record.*` only. A payload without a version is not quiet.
- `records.import` writes as `tenant.imports.created_by`, also in a support session, and only the owner may act on a project; nothing changes `owner_user_id`. So the check of the user does not make an import loud, provided S05 starts the import as the project's owner.
- A restore puts the history back together with the records, and the first write with an id stays the first. An undo that starts again gets new ids (design 5.6).
- Every query names the workspace; all values are parameters.
- `settleRun` does take a colleague's write with the id of a never-written row for the import's, as the builder reports for S07.

## Commands

- `pnpm test packages/server/test/intake packages/server/test/webhooks packages/server/test/workflows/triggers.test.ts packages/server/test/isolation/intake.test.ts`: 127 files, 6411 tests passed. It includes the three files of "Done when".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS07a`: ok.

Not checked: the full verify (not for a reviewer; S05's run covers this step), `mark.slow.test.ts` as KIMP17 in full, and the writes of the real load and undo, which do not exist yet.
