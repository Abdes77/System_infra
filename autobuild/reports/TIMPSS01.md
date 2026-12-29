STATUS: DONE

# TIMPSS01: What exists

Code as `main` holds it at this branch (head f64e91f6e). Paths: `S` = `packages/server/src`, `R` = `packages/records/src/store`, `J` = `packages/jobs/src`.
Everything below was read in the code; only the two commands under "Done when" were run. Lines marked *(review)* were added by the reviewer, who also tried point 1 (TIMPSS01.review.md).

**The points that change later steps** (details under "## For the briefs"):
1. A role that may create but not read a type gets `forbidden` for every row of an `upsert` import. The design hands every batch over as `upsert` (C4).
2. A cancelled import no longer emits `records.import.done|fail` with `status: 'unchanged'`. Expired and restored imports emit nothing per import.
3. An `expired` import with 100 row errors carries no ending code.
4. `checkQuota` with 0 rows to create still refuses a workspace that is over its limit.
5. *(review)* A restore to a moment before the hand-over takes the import and its ledger rows away; what a slice at work still writes then is in no ledger: loud, without a link, and nothing can settle it.

## C3 table

| Row of C3 | Holds? |
| --- | --- |
| Start an import from a job | Holds, with differences. The insert is no longer in `procedures/csv.ts`: it is `writeImport` (`S/imports/start.ts:106-143`), called by `importStart` (`S/procedures/csv.ts:487-525`). Lines `{ commandId, cells }` (`start.ts:129`), 500 a chunk (`IMPORT_CHUNK_ROWS`, `S/procedures/csv-import.ts:60`), event `jobEvent(RECORDS_IMPORT_JOB, { importId })` (`csv.ts:522`, `J/enqueue.ts:15`). The job reads from the row also `started_by_staff` and `match_field_id` (`S/jobs/records-import.ts:144-155`), and from elsewhere the command log, the legal entities, the person's access and the billing stage |
| Know when it ended | **Differs.** `records.import.done` `{ importId, status: 'done', created, updated }` (`records-import.ts:556-589`) and `records.import.fail` `{ importId, status: 'failed' }` (`:316-343`) come only when the job itself ends it. `lockActive` now throws `Overtaken` (`:271-287`), the transaction rolls back and **no event** is written for an import cancelled meanwhile (`:357-369`): the design's `status: 'unchanged'` (C3, 5.4) is gone. `records.import.cancel` `{ importId, status }` comes from the procedure only (`csv.ts:545-573`), not from `cancelImport` (`start.ts:151-163`). `expired` and `restored` send no per-import event (see "## Ends of an import") |
| Know what each row became | Holds. `writtenBy(db, typeId, writes)` (`R/written.ts:26-58`), at most 1,000 (`:13`), `Map<commandId, { version, action }>`, actions `create` and `update`. Every create and update writes a history row with the command id (`R/history.ts:64-85`), an update that changes no value too (`version = r.version + 1`, `R/write.ts:662`). The command log keeps 14 days (`packages/db/src/command-log.ts:21`) |
| Know why a row failed | Holds, with a difference: `errors` holds the first 100 **entries**, not rows (`records-import.ts:554`). One row can have several (`:518`, `:543`), so 100 entries can be fewer than 100 rows, and the last listed row can be listed only in part |
| Mark the records | Holds. The command id is in the history; `commandIdOf` (`R/history.ts:236`), `isQuiet` (`S/intake/mark.ts:72`) |

The known differences:

- **`match_field_id`, `schedule_id`, `started_by_staff`**: confirmed, all nullable (`packages/db/migrations/tenant/0950_import_schedules.sql:53`, `0622_imports_staff.sql:6`). `writeImport` writes them (`start.ts:111-127`). The job reads the first and the last; `schedule_id` is read by `S/import-schedules/store.ts:100`, not by the job. The hand-over leaves all three null (`load.start` refuses a support session, so there is no staff id).
- **Legal-entity cells** (`resolveEntities` `csv-import.ts:494`, `importEntities` `:467`; job `records-import.ts:459,504`): confirmed. No plan can fill such a field: `targetsFor` leaves `legalEntity` out (`S/intake/targets.ts:44`). A dry check still needs `importEntities(db, type, columns, locked, true)`, else a required `legalEntity` field, which the store fills with the default entity, is reported `required`.
- **Document tables with `dry`**: confirmed. `dryCheck` (`csv-import.ts:897`) does not judge draft state or the parent; `writeRow` with `dry` does (`dryDocument`, `:698-765`).
- **A line's `version`** (TIMPDW): confirmed. Members allowed are `commandId`, `cells`, `version` (`records-import.ts:165-189`); any other member is `invalid_row`, and so is a version outside `upsert`, on a blank line or without an id (`:491-515`). The hand-over writes `{ commandId, cells }` only.
- **`errors[].row`**: `index + 2`, `index` being the 0-based place in the import's rows (`records-import.ts:490`); the header is row 1. So the ledger's `line` = `row - 2`. Rows 0 and 1 speak of the file. `rows_missing` carries `from + 2` (`:551`). A line whose cells are all blank is skipped without error and without write (`:501`); a batch row always has its `id` cell, so this does not arise.

## Load path

**`prepareImport` can be used; `writeImport` cannot.**

- `writeImport` makes the command ids itself (`S/imports/start.ts:129`, `newId()`) and has no way to take them; the ledger needs them first, and an `open` row handed over again keeps its id (C4, C9). The hand-over therefore writes its own two inserts, beside `start.ts:106-143`: `tenant.imports` (`tenant_id, id, type_id, mode, header, rows, created_by`) and `tenant.import_chunks` (`seq`, `first_row`, `lines` of `IMPORT_CHUNK_ROWS`), then `jobEvent(RECORDS_IMPORT_JOB, { importId })`. `RECORDS_IMPORT_JOB` and `IMPORT_CHUNK_ROWS` come from `procedures/csv-import.ts:60,62`.
- `prepareImport(rights, limits, { typeId, mode, header, body })` (`start.ts:62-97`) is usable as it is: `rights` = `{ store, schema: access.schema, policy: access.policy }` of `recipientAccess` (`S/notifications/recipient.ts:33`). Pass `{}` as `limits`: the default `import.rows` is 5,000 (`packages/config/src/fair-use.ts:32`), while a workspace's own value under 1,000 would refuse a full batch (`start.ts:72`). Its `creates` (a `getMany` over the ids, `:93-95`) is not needed.

What `importStart` refuses, and what a hand-over must do:

| Refusal of `importStart` | Where | Hand-over |
| --- | --- | --- |
| stage `restricted` / `shut` | `S/middleware/stage.ts:12-18`, `gate.ts:57-58` | `load.start` by its own `effect: 'change'`; while loading the jobs wait or drop (`## Account`) |
| `records.csv` off (`NOT_FOUND`) | `gate.ts:60` | **must refuse**: `load.start` `imports_off`; the load ends or waits rather than hand over, else the import is stranded (`## Account`) |
| workspace full, by `meta.quota` | `gate.ts:85-99`, `packages/api-contract/src/contract/records.ts:139` | deliberately not (`## Quota`) |
| unknown type | `csv.ts:604-606`, `start.ts:68-69` | `prepareImport` |
| no right to import (`mayImport`) | `csv.ts:607-608`, `start.ts:70-71` | `prepareImport` |
| text over 5 MB, `too_large` | `csv.ts:635-637` | **not in `prepareImport`**: the hand-over must bound a batch's bytes itself (`IMPORT_MAX_BYTES`, `csv-import.ts:54`); a staged row may hold up to 50 MB (`S/intake/collect.ts:388`) |
| rows over `import.rows` | `start.ts:72` | the one exception; a batch is at most 1,000 |
| header `duplicate_column`, `unknown_column` | `start.ts:73-83` | `prepareImport` |
| match field | `start.ts:85-91` | none is used |
| quota `records.count` for new rows | `csv.ts:497,652-659` | `load.start` once, not per batch |
| not a member, tenant not active (session) | request path | `recipientAccess` is null: `no_access` |

## Ends of an import

`status` is one of `queued, running, done, failed, cancelled` (`0621_imports.sql`). "Still writes" means a slice of `records.import` that was at work when the import was ended by somebody else. A slice does not reread the status; it stops after `SLICE_MS` 4 s between rows (`records-import.ts:486`, `S/limits/bulk.ts`), the runner's limit is 20 s (`J/run.ts:71`), and `settleRun` allows 30 s (`CANCELLED_WRITES_MS`, `S/intake/settle.ts:76`).

| End | `status`, code in `errors` | Event | Who may write after it, how long |
| --- | --- | --- | --- |
| done | `done`, none | `records.import.done` | nobody. An overtaken run can only repeat the same command ids |
| done with row errors | `done`, `failed` > 0, first 100 entries | `records.import.done` | nobody, as above |
| failed by the job (`endFailed`, `:316-343`) | `failed`: `no_access` row 0 (`:400`); `not_found`, `forbidden` row 1 (`:406,411`); header codes row 1 (`:416`); `match_*` row 1 (`:423,535`, never for the intake); `rows_missing` row `from + 2` (`:551`). The ending entry stands **after up to 99 row errors** (`:322-323`) | `records.import.fail` | nobody: the run that ends it writes nothing more |
| chunks missing | `failed`, `rows_missing`: the chunks are gone or one in the middle is (`:488`, `:548-552`; with a gap the slice before saves its progress first) | `records.import.fail` | nobody |
| cancelled (`csv.ts:545-573`, `start.ts:151-163`; the import schedules cancel only their own, `S/import-schedules/fire.ts:319`) | `cancelled`, no code added, errors as they were; chunks deleted | `records.import.cancel` (procedure only) | a slice at work goes on to the end of its slice (seen in `packages/server/test/limits/import-job.test.ts:514-534`); its commit is `Overtaken`, no done event. `settleRun` waits 30 s (`settle.ts:121-126`) |
| expired (`S/jobs/records-import-sweep.ts:71-95`) | `failed`; row 0 `expired` **only when fewer than 100 entries** (`:74-77`), else no ending code. 7 days after `created_at`; chunks deleted | none per import (`records.import.swept`, counts only, `:127`) | the sweep shares the queue `bulk` (one job a workspace, `packages/db/src/queue.ts:246-249`), so only a slice the runner had cut off at its limit and that still runs. `settleRun` does not wait today (F5) |
| restored (`packages/server-admin/src/restore/swap.ts:214-235`) | `failed`, row 0 `restored`, appended without the cap (may be entry 101); chunks deleted | none | a slice begun before the swap may write its remaining rows after it; `settleRun` does not wait today (F5). The hook also fails the intake's runs as `restored` (`restore/intake.ts:120-121`) |
| *(review)* gone by a restore to a moment before the import was made (`tenant.imports`, `import_chunks`, `intake_writes` and `intake_runs` are all `restore`: `packages/db/src/tenant-tables.ts:239-249`) | no row any more, so neither `restored` nor a status | none | a slice begun before the swap writes on, as under "restored"; its last commit finds no row and is `Overtaken` (`records-import.ts:285,366-367`). The ledger rows are gone too, so `settleRun` finds nothing to settle or to wait for, and `isQuiet` finds no mark |
| row deleted | 30 days after `finished_at` (`records-import-sweep.ts:82-87`) | none | nobody; errors are gone, `settleRun` reads `i.id is null` |
| **not ended**: the job failed its last attempt (5, `queue.ts:249`), its event was recorded done for a missing feature, or the tenant closed | stays `queued` / `running` | none | until `expired` |

## Noise

Every reader of `record.*` in `packages/*/src`:

| Reader | Where | Noise or bookkeeping | Asks `isQuiet` |
| --- | --- | --- | --- |
| `workflows.trigger` | `S/jobs/workflows-trigger.ts:209`, ask at `:99` | noise | yes |
| `webhooks.fanout` (topics `record.created/updated/deleted`) | `S/jobs/webhooks-fanout.ts:129-137`, `S/webhooks/events.ts:131,138,145` | **noise** | **no**. T09E is closed; S07a adds it |
| *(review)* `webhooks.deliver`, which reads the record of a `record.*` delivery again when it makes the call | `S/webhooks/payload.ts:49-59`, `S/webhooks/events.ts:95-113` | noise, but only of a delivery row the fan-out made | no. Quiet fan-out makes no row. A call that still waits for an earlier save of a person sends the values as they are then, those of an imported update among them (`S/webhooks/reaction.ts:23-30`) |
| `formula.recompute` | `S/jobs/formula-recompute.ts:155` | bookkeeping | no, rightly |
| `records.links.apply` (`record.deleted`) | `S/jobs/record-jobs.ts:361` | bookkeeping (a load deletes nothing) | no, rightly |
| change log written with the event | `packages/db/src/write-path.ts:196-230,278`; read by the change feed and `R/rollup/sync.ts:95,132,372` | bookkeeping (screens, stored totals) | no, rightly |
| restore reading `record.deleted` from the outbox | `packages/server-admin/src/restore/deleted.ts:545` | bookkeeping | no, rightly |
| `outboxHandlers` | `S/cron.ts:42` | no `record.*` key | - |

Polls (`REACTION_NAMES`, `S/assistant/reactions.ts:30-42`): `schedule` sweep (`S/schedule/sweep.ts:134`) and `schedule.calendars` (`S/schedule/calendars/sync.ts:205`) act on `tenant.schedule_holds`, `inbox` sweep on `tenant.inbox_messages`; an import writes records only, no hold and no message row, so they stay silent for imported records (a hold never comes to stand on one later: every new booking gets a new id: `S/schedule/book.ts:343`, `S/schedule/calendly-events.ts:362,406`). `totals.check`, `totals.sync` are bookkeeping. `access` and `api.keys` only answer the assistant's question whether a save has consequences; they send nothing. Workflows on a schedule read records and will find imported ones (C6 accepts that). `integrations` (TINT) is not in `main`: there is no `S/integrations`.
No other noisy reader found, so S07a has `webhooks.fanout` alone.

## Account

`records.import` names no `account` (`S/jobs/records-import.ts:613-621`: queue `bulk`, feature `records.csv`), so it **waits** (`DEFAULT_JOB_ACCOUNT`, `J/account.ts:51`).

- Stage `restricted` / `shut` or tenant not active: the runner does not run it; the same event comes again every 3,600 s, neither done nor failed (`J/run.ts:393-402`, `account.ts:54`). The handler's own 900 s pause (`records-import.ts:385-387`) is only for a stage that changes between the two reads. Nothing is written, no event is sent.
- Closed tenant: skipped (`run.ts:351-353`).
- `records.csv` off when the job runs (switched off, or off under a trial offer, which applies to a waiting job): the event is **recorded done** and the job skipped (`run.ts:407-424`). The import stays `queued` and nothing sends it again.
- `records.import.sweep` (`core`, no account) is passed by while the account is not open. After the reopening it may run before the import's next turn and expire an import older than 7 days, without an event.

For a load: it gets no event while its import waits, so it just waits with it; those days must not count towards `stalled`; an import can end `expired` or stay stranded without telling anybody, so only `intake.sweep` finds that load (`STUCK` asks only when the import is over, `S/jobs/intake-sweep.ts:197-205`; with `records.csv` off the import is not over until day 7).

## Quota

Confirmed with one condition.

- The gate runs `meta.quota` before the handler and calls `quotaRefusal` without `add` (`S/middleware/gate.ts:85-99`), so `add = 1` (`S/limits/quota.ts:315-330`): refused when `used >= limit`. It would refuse a full workspace before `NOT_FOUND` and before a load that only updates. So no `meta.quota` on `load.start`.
- `quota-sites` only checks procedures listed in `QUOTA_SITES` (`tools/checks/quota-sites.mjs`), so a `checkQuota` in the handler needs no line there.
- *(review)* `checkQuota` refuses only where the limits are enforced: `limits.enforce` = 1, or `LIMITS_ENFORCE=1` without a value of its own. Otherwise it counts `over.records.count` and lets the call pass (`S/limits/mode.ts:13-20`, `quota.ts:286-291`).
- `checkQuota(ctx, 'records.count', creates)` (`quota.ts:347`) passes when `used + creates - 1 < limit`. With `creates = 0` it still refuses when `used > limit` (a lowered limit, or imports past it). **So S08a must call it only when `creates > 0`**, as `recordQuota` does (`csv.ts:652-659`). Context: `{ tenantId, limits, usage }`. Nothing else is needed; the job `records.import` checks no quota.

## Reused

No new npm package. Nothing was searched or copied (rule 14: platform-specific). Lines are of the named file.

| Step | Call, do not rewrite |
| --- | --- |
| S03 | `applyPlan` (`packages/intake/src/apply.ts:124`), `loadOrder` (`packages/intake/src/plan.ts:216`); `csv-import.ts`: `readHeader` :211, `readRow` :372, `neutralise` :88, `restore` :92, `columnsOf` :161, `isBlankRow` :368, `lockedFields` :177, `policyOf` :150; `targetsFor` (`S/intake/targets.ts:67`); `normalizeEmailKey` (`S/inbox/leads-resolve.ts:94`); `listTenantMembers` (`S/auth/members.ts:163`, rows with `userId`, `email`); `store.getMany` |
| S04 | `workOnRun`, `noteDropped`, `takeUp`, `endRun`, `accountNow` (`S/jobs/intake-run.ts:143,120,77,72,37`); `commitInSlice` (`S/intake/collect.ts:125`); `store.ts`: `readySizes` :1762, `readTable` :1777, `saveProgress` :659, `saveCursor` :694, `deleteRows` :766, `moveRun` :845; `checkPlan` (`plan.ts:177`); `settle.ts`: `ledgerOf` :89, `settleRun` :403; `writeRow` :635, `dryRowOf` :554, `dryCheck` :897, `importEntities` :467; `SLICE_MS` |
| S05 | `store.ts`: `ownProject` :436, `ownPlan` :1892, `runView`; `changing` (`S/procedures/intake/projects.ts:74`); `usageNow`, `usedOf`, `quotaLimit` (`limits/quota.ts:244,254,92`) |
| S06 | `prepareImport` (`imports/start.ts:62`); `jobEvent`; `RECORDS_IMPORT_JOB`, `IMPORT_CHUNK_ROWS`, `IMPORT_MAX_BYTES`, `mayImport` :184; `recipientAccess`; `newId` |
| S07 | `settle.ts`: `settleRun`, `ledgerOf`, `afterWritten` :302, `KnownOf` :60, `CANCELLED_WRITES_MS` :76; `writtenBy`, `untouchedSince` (`R/written.ts:26,71`) |
| S07a | `isQuiet` (`S/intake/mark.ts:72`) |
| S08a | `store.ts`: `ownProject`, `ownProjectForUpdate` :445, `refuseActiveRun` :579, `startIntakeRun` :598, `linkOf` :927; `checkPlan`; `checkQuota` |
| S08b | `cancelImport` (`imports/start.ts:151`); `settleRun`; `workOnRun`, `noteDropped`; `store.ts`: `RUN_JOBS` :232, `noteEventDropped` :885, `EVENT_DROPPED` :879; the unique index on `batch_import_id` (`4000_intake_projects.sql:98-99`) finds a load by its import |
| S09 | `csvLine` (`procedures/csv.ts:132`), `neutralise`; `defineNotificationKind` (`S/notifications/kinds.ts:59`) |
| S08 | the functions of S06 to S09; `loadOrder`; `accountNow` |
| S09b | `startLoad`, `reportOf`, `skippedPage`; `changing`, `ownProject` |

## For the briefs

- **S02, S03, S04, S06, S08 (rights; the important one).** `store.get` throws `ForbiddenError` for a type the person may not read (`R/get.ts:290-305`), and `writeRow` in `upsert` calls it for every row with an id (`csv-import.ts:671`), live and `dry`. A role that may create but not read gets `forbidden` for every row, while `records.create` works. The design's "mode is always `upsert`" (C4, C3) and S06's "`handOver` writes ... `mode: 'upsert'`" are wrong for new rows. Correction: **a batch of new rows is `mode: 'create'`, a batch of updates `upsert`** (split by action as well as by `leftOut`; `create` with an id column creates with that id, `csv-import.ts:686`, and reads nothing). A row handed over again is still safe: a claimed command id is skipped (`records-import.ts:501-503`), and settling asks the history first. The preview's dry check for a new row must not call `get` either. S02's matrix (every mix of read, create, update) shows it. *(review)* Tried with T06C's real job and a role with create and update but no read on deals: `upsert` answers `forbidden` in the dry check and for both rows (`done`, `created` 0, `failed` 2); `create` with the same `id` column makes both records under the ids given.
- **S03.** "Legal-entity columns": there are none in a plan (`targets.ts:44`). A line table's document is an ordinary reference field.
- **S04.** `writeRow` with `dry` refuses `document_parent` for a line whose document the same load creates. Seed `DryRow.documents` (the `Map` of `csv-import.ts:703-721`) with a stand-in draft `{ values: {} }` for each planned document id. Entities: see "## C3 table".
- **S06.** Do not call `writeImport`; pass `limits: {}` to `prepareImport`; bound a batch by bytes too (`## Load path`).
- **S07.** The code of a `failed` import can be **absent** (`expired` behind 100 entries): `errorsOfImport` answers `code: null` then, and no row error may be taken for it. `restored` may be entry 101. Errors are entries: collect all codes per row, and 100 entries may name fewer rows. F5: an expired import without its code looks like one that failed by itself, so wait for every `failed` import whose ending code is not one the job writes (`no_access`, `not_found`, `forbidden`, `rows_missing`, header codes). *(review)* F5 cannot be closed for an import that a restore took away with its ledger rows (`## Ends of an import`): say so under `F5:`; it is at most the rest of one slice.
- **S07a.** `def.subject` of the webhook events gives no `version` (`webhooks/events.ts`, `recordOf`); `isQuiet` needs `{ typeId, id, version }` from `event.payload`. Ask for `record.*` topics only, after `wantedBy` and before the commit (`webhooks-fanout.ts:75-77`).
- **S08.** No `.done`/`.fail` follows a cancel, and nothing at all follows `expired` or `restored`; the brief's "read from its row" stays right. The job is also woken by every ordinary import: no run by `batch_import_id`, no write. It must not hand over while `records.csv` is off.
- **S08a.** Call `checkQuota` only when `creates > 0` (`## Quota`); its test of a full workspace needs `limits.enforce` = 1. `imports_off` is `records.csv` missing from the context's features; the gate checks `intake.core` only.
- **S08b.** `cancelImport` writes no event: `finishLoad` comes back with `again`, it does not wait to be woken. A null code from `errorsOfImport` is `import_failed`. F7 stands at `intake-sweep.ts:287-297` (`r.state = 'paused'` has no `IMPORT_OVER`). With `load` in `RUN_JOBS` and no job until S08, a cancel queues a topic nobody takes; harmless inside the one full run of S08b to S09b.
- **S09.** No `intake.*` notification kind is in the tree (TIMPS2 is not merged): S09 makes `intake.finished` and `intake.failed`.
- **S12a.** Point 2 includes the byte limit (`csv.ts:635-637`).
- **S05, S09b, S10, S10b, S11, S13a, S13.** Nothing found beyond the above. **S13a** writes into DECISIONS, if S06 does it so: new rows are handed over as `create` (a change to C4).

## Done when

| Item | Result |
| --- | --- |
| Eight sections, each with files and lines | above; the headings were checked with `grep` before the file was put in place |
| `pnpm test packages/server/test/limits` | exit 0: `Test Files 14 passed (14)`, `Tests 198 passed (198)` |
| `node tools/checks/quota-sites.mjs` | exit 0: `quota-sites ok: 11 quota sites carry their meta.quota (0 listed procedures not in the contract yet)` |
| `git status` shows no change outside `autobuild/reports` | before this file was written `git status --porcelain` showed only ` M autobuild/state.json`, the orchestrator's, changed before this attempt began and not touched by it |
| Reviewer checks sections 2, 3, 4 against the code | the orchestrator's review; not done by the builder |

Deviations: none. No code, no other document.
Skipped: none. No live check belongs to this step.
