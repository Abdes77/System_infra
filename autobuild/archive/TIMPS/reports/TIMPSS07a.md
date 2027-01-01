STATUS: DONE

# TIMPSS07a: An import stays silent, and a person's own change does not

F3: the mark is narrowed, in `packages/server/src/intake/mark.ts`. Proof by test that nobody can use such an id was not possible: the store accepts a ledger id from anybody who may write the record, before the import has claimed it or after the command log forgot it (14 days). A version is now the import's only when all of this holds as well:
- It is the **first** version of the record that the **project's owner** made with that command id (`versionOfCommand` of `@erp/records`, read from the history in the same read transaction). This applies to `command_id` and to `undo_command_id`, settled or not.
- If the row was handed over with an import of `mode: 'create'`, the version is 1.

What stays of F3: the project's owner, and nobody else, can still make one write quiet: the first one with the id of a ledger row that the import itself never wrote. The history cannot tell that write from the import's, and the protected cases (`isolation/intake-cases/mark.ts`, case 8) make "the import's write" in exactly this way. No procedure answers a command id of the ledger.

## Done when

**The tests.** `pnpm test packages/server/test/intake/mark.test.ts packages/server/test/webhooks/fanout.test.ts packages/server/test/isolation/intake.test.ts`: `Test Files 3 passed (3)`, `Tests 109 passed (109)`; 102 before the step. After that run only one comment in `mark.test.ts` changed; the three files ran again in the wider run: `packages/server/test/intake`, `packages/server/test/webhooks`, `workflows/triggers.test.ts` and `isolation/intake.test.ts`: `Test Files 127 passed (127)`, `Tests 6410 passed (6410)`.

**Webhooks** (`fanout.test.ts`, "what an import wrote"):
- By default no `queued` row, no `held` row for a paused endpoint, and no commit; the same for an import that sets off `workflows` only. With `setsOff: ['webhooks']`, and for a save by hand with or without a command id, both rows: "queues and holds nothing by default, everything with `webhooks`, and an ordinary save always".
- A person's later changes of an imported record are queued; the import's own update and its undo (a change and a delete) are not: "queues a person's later change …".
- A module's own event whose payload names an imported record goes out: "a module's own event about an imported record …".

**The finding** (tests named `TIMPS1-F3`): in `mark.test.ts` a later use of the same id by the owner, a write of somebody else with the id of a row never written (also once the row says `written`), and version 1 alone for a `create` batch; in `fanout.test.ts` the later use of an id, through the job.

**Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node autobuild/steps/timps-gate.mjs owns TIMPSS07a`: `timps-gate owns: ok`. The full verify was not run (out of scope).

**Faults**, planted one at a time and removed; each turned tests red:

| Fault | Red tests |
| --- | --- |
| `isQuiet` asked after the delivery is written | three of "what an import wrote" and the module's event |
| the mark by record id alone | eight, among them "queues a person's later change …" and two of `TIMPS1-F3` |
| the question asked for every topic | "a module's own event about an imported record …" |
| the history not asked | the later use of an id (both files), the write of somebody else |
| a write of somebody else let through | "the write of somebody else …" |
| the rule for `mode: 'create'` left out | "what a batch of new rows handed over marks version 1 alone …" |
| `isQuiet` not asked at all; asked for `workflows` | four; one |

## For the next steps

- **S06, and TIMPS2 for undo**: the mark counts on the write having the project's owner as its user (`tenant.imports.created_by` for a batch). A write made as anybody else would be loud. `ownProject` already lets only the owner act on a project.
- **S07**: `settleRun` still takes a colleague's write with the id of a handed row that was never written for the import's (`writtenBy` does not look at the user) and makes a link of it. The mark no longer follows it. Seen by reading, not changed: `settle.ts` is S07's.
- **S13a** writes: FINDINGS (F3 closed, with what stays), the line for DECISIONS below, `docs/ARCHITECTURE.md` "The mark and settling" (it still says that `webhooks.fanout` does not ask), and `docs/HOWTO.md` "Ask whether an import made a record" (`webhooks.fanout` is a second example).
- Line for DECISIONS: "TIMPSS07a: TIMPS1-F3 is closed by narrowing the mark, not by a proof that such an id cannot be used: a version is an import's only when it is the first of its record that the project's owner made with the command id, and version 1 for a row of a `create` batch."

Deviations:
- The question about webhooks takes type and id from `def.subject`, which reads them from `event.payload` and checks them, and only the version from the payload directly. A `record.*` event without a version is not quiet, as before.
- The narrowing also covers `undo_command_id` and the user of the write, which the brief does not name; its outcome ("no write of a person becomes quiet") needs both.
- The mark costs one more read by primary key, only when the ledger holds the id.
- No line in `docs/DECISIONS.md`: `timps-gate.mjs owner docs/DECISIONS.md` answers no, since S02 and S03 changed it after the last full run. S13a owns the file; the line is above.

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing was searched and no dependency added; the step is specific to this platform. Reused: `versionOfCommand`, `commandIdOf`, `isQuiet` and the helpers of `mark-support.ts`.
