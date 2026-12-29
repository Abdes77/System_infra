# Review of TIMPSS01: What exists

The step is a report without code, so the repairs are lines in `autobuild/reports/TIMPSS01.md`, each marked *(review)* or listed here. No code, test or frozen contract file changed.

## Problems found and repaired

1. **Medium. An end of an import was missing (`## Ends of an import`).** `tenant.imports`, `import_chunks`, `intake_writes` and `intake_runs` are all `restore` tables (`packages/db/src/tenant-tables.ts:239-249`). A restore to a moment before the hand-over takes the import and its ledger rows away. It does not become `restored`; it is gone. By reading: a slice at work then writes the rest of its rows with no ledger row, so they are loud, have no link, and `settleRun` has nothing to wait for. S07's repair of F5 cannot catch this. Added as a row, as point 5 at the top, and at S07 under `## For the briefs`.
2. **Low. A reader of `record.*` was missing (`## Noise`).** `webhooks.deliver` reads the record again when it makes the call (`webhooks/payload.ts`, `webhooks/events.ts`). An import's own events make no delivery once S07a is in, but a call still waiting for an earlier save by a person carries the values an import wrote meanwhile. Row added. S07a keeps `webhooks.fanout` as its only place.
3. **Low. `## Quota` left out that `checkQuota` refuses only where limits are enforced.** In `observe` it counts and lets the call pass (`limits/mode.ts:13-20`). S08a's test of a full workspace needs `limits.enforce` = 1. Added in both places.
4. **Low. The most important correction (new rows as `create`, not `upsert`) was "by reading, not tried".** Tried; it holds. The report now says so with the result.
5. **Low. Two facts lacked their evidence.** `cancelImport` has a third caller, the import schedules, for their own imports only (`import-schedules/fire.ts:319`). A hold never stands on an imported record, because every new booking gets a new id (`schedule/book.ts:343`, `schedule/calendly-events.ts:362,406`). Both added.

## Checked against the code, not against the report

- **Load path:** `imports/start.ts` whole; `importStart`, `importTarget`, `openImport` and `recordQuota` in `csv.ts`; `gate.ts`, `stage.ts`; `readHeader`, `writeRow`, `dryDocument`, `rowsToCreate` and `dryCheck`; `get` and `getMany` of the store; `recipientAccess`. The table of refusals is right.
- **Ends:** `records-import.ts` from line 60 to the end, `records-import-sweep.ts`, `cancelImport`, `stopImports`, the restore hook of the intake, `settle.ts` from line 50, the runner's decisions in `run.ts`. Apart from point 1 the table is right.
- **Noise:** my own search for `onEvent`, `outboxHandlers`, record topics, the change log and every `registerRecordReaction`; the sweeps of schedule, calendars and inbox read for what they act on. Apart from point 2 nothing was missing.
- **C3, Account, Quota, Reused:** the cited lines opened, not every one of them. Those opened point where the report says.
- **Tried:** a temporary test with T06C's real job, for a role with create and update but no read on deals. `upsert`: `forbidden` in the dry check and for both rows, nothing written. `create` with an `id` column: both records made, each with a history row under the id given. The test file is removed.

## Commands

- `pnpm test packages/server/test/limits`: 14 files, 198 tests passed.
- `node tools/checks/quota-sites.mjs`: exit 0, 11 quota sites.
- `node autobuild/steps/timps-gate.mjs report TIMPSS01 <the eight headings>`: ok, also after the edits.
- `git status`: changes only under `autobuild/`. `autobuild/state.json` is the orchestrator's; I did not touch it.
- `pnpm verify` was not run: `_common.md` ("Reviews") and the brief forbid it to a reviewer, and no code changed.

## Not checked

- Point 1 and the report's statements about a slice that writes on after `expired` or `restored` are by reading. No restore or sweep was run beside a slice at work; S07's brief asks for that test.
- I read the briefs of S02, S03, S04, S06, S07, S08a, S08b, S09 and S12a only. What the report says about the briefs of S05, S07a, S08, S09b, S10, S10b, S11, S13a and S13 is the builder's word.
