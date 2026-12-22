# Part 40, the intake core: independent review of the design

What was reviewed: `docs/design/part-40-core.md` and the specs of TIMPS1, TIMPS2 and TIMPS, at
`54216c67`. The reviewer did not write them. The code was read on `main` at `25c73fd5`, which holds
T06C; file and line numbers are of that commit. Sister designs: `part-40-sources.md` at `e7dbefe7`,
`part-40-documents.md` at `65ff3c6b`; in a second pass `part-40-sources.md` as reviewed
(`54c24965`) and `part-40-settings.md` (preferences, people, files) at `e8772893`. Only documents were changed. No test was run: there is no code
yet, and every statement below comes from reading.

**Verdict.** The shape of the design holds: T06C's import job is reused without a changed line, the
mark is the command id, and records are written only through the store. Four faults would have made
duplicates or lost records from the undo (findings 1 to 4). All findings are repaired in the design
and the specs, except what section 3 lists.

## 1. Findings, sorted by what a track would lose

"Design" is `part-40-core.md`; the section in brackets is where the repair stands.

**1. The load settled a batch and prepared the next one in one commit, from what it had read before.**
The next level's references to records of the batch just ended would have been judged by rows not
yet settled, so they would have been dropped as not found or not imported. Where: 5.4, "The turn
reads everything first, then makes one `ctx.commit`". Changed: two commits. Settling comes first
with `commitChange(ctx.db, …)` and leaves `batch_import_id` set, so that a turn cut off in between
can go on; one `ctx.commit` then stops or hands over (5.4; Q40.135 with a test between the two).

**2. A load that ended without a last turn left written records without a link.** `internal` on the
last attempt, `stalled` and `restored` all did. The next preview would have created those records
again, and undo would never have found them. T06C makes this real: its sweep ends an import after 7
days and emits only its own event, no `records.import.fail`
(`packages/server/src/jobs/records-import-sweep.ts:20`, `:127`). Changed: `settleRun`, called
by every end of a run, the next preview, undo and the daily sweep (5.4, 5.3, 5.7; Q40.116, Q40.136).

**3. What a row became was read from `tenant.command_log`, which forgets and is not rewound.** It is
emptied after 14 days (`packages/db/src/command-log.ts:20`), and a workspace in the stage
`restricted` waits longer than that. A restore keeps it (`packages/db/src/tenant-tables.ts:96`,
`keep`) while the records and their history go back (`:30`, `restore`), so it would name records
that no longer exist. Changed: read the record's own history, which holds the command id, the version
and the action for good (`docs/contracts/records.md` §6.13, §6.14; `commandIdOf`,
`packages/records/src/store/history.ts:142`). `writtenBy` is a new function in a file of its own,
because T12D changes `history.ts` (C3; Q40.116).

**4. After a restore, a repeated undo would have deleted nothing and said it had.** The log still
holds the undo's command ids, and the store answers a repeated `remove` like a successful one
(§6.14). Changed: a new undo run gives new ids to every row whose old id is not in the history (5.6;
attack case 18; Q40.165).

**5. The restore hook would never have run.** Nothing in the product calls `registerRestoreReplay`
today; `REPLAY_REQUIRED` names only `erasures`
(`packages/server-admin/src/restore/replay.ts:89`, `:119`). Sources would also have stayed
`staged`, so "collect the files again" would have answered `nothing_to_collect`. Rows of a project
made after the snapshot would have stayed for ever: a `transient` table is neither copied nor emptied
(`restore/stage.ts:30`). Changed: where the hook is imported, its line in `REPLAY_REQUIRED`, sources
back to `uploaded`, the code `file_gone`, rows of no project swept (3, 5.7; Q40.111).

**6. The mark could be borrowed.** `importMarkOf` asked only whether the command id was in the
ledger. Ids handed over and refused are never used, used ones can be used again after 14 days, and
the ledger is in the staff export. Somebody holding such an id could have written a record that
starts no workflow. Rights, rules and the audit entry were never at risk. Changed: the ledger row
must be of the same type and record, not `open` or `refused`, and not of another version (C5; attack
case 8; Q40.110).

**7. A consumer of record events outside workflows was left without an owner.** On TINT's branch
`integrations.plan` takes `record.*` (`packages/server/src/integrations/jobs.ts:106` there) and
would push every imported record to an outside service. The design named the line but no track that
adds it. Changed: whoever merges second adds it; TIMPS1S09 looks (C6, 11; Q40.110). **The chain
session still has to put the other half into the specs of TINT and T09E.**

**8. A stuck run of any kind but a load blocked its project for ever.** Only loads were found by the
sweep, and a cancel only set a flag that a job must read. Changed: the sweep queues every run that
stands still, except paused ones and those of a workspace whose billing stage makes them wait;
`runs.cancel` queues the run's topic (5.4, 4.3).

**9. Staging had a limit of rows but none of bytes.** The reader lets one file unpack to 500 MB
(part design 14.2), and a project may have 20 files. Changed: `intake.staged_bytes`, 500 MB a project,
the sum of `intake_objects.bytes`, code `too_many_bytes` (the sources design's word), and an estimate
of the size for 250,000 rows (3, 4.4, 5.1). The estimate, about 100 MB for 10 short columns, is not
measured; TIMPS1S06 measures it.

**10. `beginObject(tx, …)` emptied up to 250,000 rows in one transaction**, which may last 5 seconds
(`packages/db/src/tenant-db.ts:32`). Changed: 20,000 rows a commit, called again until done (10).

**11. How an import ended was taken from the event's topic.** `records.import.done` and `.fail` are
also emitted for an import that was cancelled meanwhile
(`packages/server/src/jobs/records-import.ts:251`, `:404`, `status: 'unchanged'`). Errors with row 0
or 1 speak of the whole file and could have been read as lines -2 and -1. Changed: the status comes
from `tenant.imports`; only rows of 2 or higher refuse a line (C9, 5.4).

**12. "Never overwrites a person's work" promised too much.** T06C updates a record at the version it
finds (`packages/server/src/procedures/csv-import.ts:328-333`), so an edit made between hand-over and
write is overwritten in the fields the import carries. Changed: the window is stated and counted as
`changed_during` (C11; Q40.137).

**13. "Undo never sets off `clear` or `cascade`" promised too much.** The question whether something
points at the record is asked before the delete, not inside it (`blockedBy` runs in the store's
transaction and knows only `block`: `packages/records/src/store/links.ts:104-112`). Changed: the
claim, and Q40.162 as a test that can pass or fail (C19). Three gaps in the same section are filled:
an update that changed nothing has no history entry, more than 50 later saves never merge
(`packages/records/src/store/merge.ts:9`), and computed or numbered fields are not written back.

**14. That undo never runs beside an import rests on the queue, and nothing said so.** A cancelled
import writes until its slice ends; `bulk` runs one job per workspace
(`packages/db/src/queue.ts:165-167`). Changed: stated in C2, with the ban on moving the jobs.

**15. A preview of a draft configuration could have started a real load.** The job acts with the
person's real rights, whatever roles were previewed. Workflows refuse this
(`packages/server/src/procedures/preview-guard.ts`). Changed: every changing procedure refuses too
(4.3; attack case 16).

**16. Documents did not fit staging.** Their design assumed cells keyed by column name, a place
beside each value and run kinds of their own. Changed: section
2 below. One trap: with `source_key` always following `read_id`, the first row of two different
documents would have been one record. Now only a connected source's `read_id` decides identity.

**17. Commands and numbers in the specs.** Two KPI commands named `*.slow.test.ts` files, which
`vitest.config.ts:42` leaves out without `ERP_SLOW_TESTS=1`: they would have run no test. KIMP11 was
given twice (the documents design has KIMP11 to 16): silence is now KIMP17. No step named the
command that proves it: each spec has a table now. `packages/db/test/tenant-tables.test.ts:26` and
`:104` pin lists and counts that TIMPS1S02 must change, as must the sentence in `docs/HOWTO.md:934`.

**18. Small ones.** The intake's own events and audit actions had no names although `commitChange`
refuses a change without an event (`packages/db/src/write-path.ts:168`). C3 still counted T06C among
the unmerged branches that change `csv.ts`; they are T12D and TS9A.

**19. Nothing let a paused run go on.** The core left it to TIMPVW, and TIMPVW's spec has no procedure
for it. Changed: `intake.collect.start` on a project with a paused run lets that run go on under its
own id (4.3, 5.1; Q40.115).

**20. Asked for by the sister designs, checked and right.** Kind `deleted` in `intake_source_info`;
the vendor account in `source_config.account`, set once; run kinds `people` and `files`. The last two
write ledger rows without an import, which `settleRun` would have passed over: a cut run would have
left the link at an old version, and undo would have kept the record as `changed`. `settleRun` now
covers them (3, 5.4, 10; Q40.100, Q40.115, Q40.116). `stagePage` writes inside the caller's
transaction, so TIMPVW's page and cursor in one `commitChange(ctx.db, …)` fit it as it is.

**21. The AI's turn could not have finished.** 5.2 gave it 60 s in the request; the hosted functions end
after 30 (`tools/build/functions.mjs:61`). Changed: one turn a call of at most 20 s, `goOn`, and
`intake_projects.plan_to_ask` for TIMPA's `stillToAsk` (3, 4.3, 5.2; Q40.108).

**22. From the reviewed documents design (`dcec5295`).** `places` is an array beside `cells`; `read_id`
stays null for documents; the reading's state is in TIMPU's own table. The run kind `document`, added
in this review's first pass, is gone: exact reading is part of `intake.collect`. `extract` stays a kind of its own,
because the sweep and a cancel find the job by it. One rule now says what `cursor`, `progress` and
`counts` may hold, one that every long job yields the queue, and one that `ai.sends` is the master of
`documents.sends` (3, 4.4, 4.5, 10). In the last, `names` forbids documents as `off` does: it promises
that no value leaves.

## 2. The point left open: a record's owner

The store sets `owner_id` to whoever writes (`packages/records/src/store/write.ts:293`, §6.8).
Settled: the source's owner stays on `intake_links.source_owner` and nowhere else; a mapped field of
type `user` works. The settings design then hands records over after the load with a new store
function, `setRecordOwner` (TIMPCO, a frozen clause with its own independent review; not judged
here). It fits the core: its writes carry command ids of the ledger. Two costs: until the hand-over a
role that sees only its own records sees no imported one, and the customer must be told (C13,
section 8); after it, an importer who may delete only their own records can no longer undo them.

## 3. What stays open

- The lines for TINT's and T09E's specs (finding 7): the chain session.
- An erasure (T12I) must call `markStagingStale`; the design says so, no spec of T12I does yet.
- KIMP5's 60 minutes for 100,000 records are not proven by anything; TIMPSS10 measures them.
- A record that undo keeps may lose its reference to its own table (5.6, `reference_cleared`).

## 4. What was checked and holds

- **The mark's reach.** Three jobs take `record.*` on `main`: `workflows.trigger`
  (`jobs/workflows-trigger.ts:157`), `formula.recompute` (`jobs/formula-recompute.ts:150`) and
  `records.links.apply` (`jobs/record-jobs.ts:344`, deletes only). Only the first makes noise.
  Notices, mails, connector calls and approvals about a record come from workflow steps. No webhook
  exists yet, and the CRM template ships no workflow. Formulas, links, search, unique values, counts
  and the change feed go on. The `if` after `workflows-trigger.ts:96` is in the right place.
- **No race.** The ledger row is committed before the import can write, and the event comes after.
- **T06C.** Shape of `imports` and `import_chunks`, row numbers, the 100 errors, the writer's present
  rights (`records-import.ts:296`), the pause by billing stage: as the design says.
- **Files.** Every query on attachments asks `kind = 'attachment'`, so an intake file is not found,
  claimed or swept by them (`procedures/files.ts:126-285`, `jobs/file-jobs.ts:196-379`).
- **Other chains.** Of the files these tracks edit, besides lists where each adds a line, only
  `workflows-trigger.ts` changes on an unmerged branch (TINT, another function).
  `store/links.ts`, `restore/replay.ts`, `notifications/kinds.ts` and `settings-module/modules.ts`
  change on none. No branch holds a migration 4000 to 4009.
- **T09F** is not rebuilt: matching by a field and schedules stay with it. No screen, no CRM word in
  `packages/`, no frozen clause. The migrations only add.
- **Isolation.** All nine tables, procedures and jobs are in K1. Staged rows are seen by the project's
  owner only. The three later code reviews now also examine settling without a person's rights, the
  path of staged rows into answers and logs, and undo after a restore.

## 5. Names and shapes the sister designs must use

For `docs/design/part-40-sources.md` and TIMPVW:

| Need | Name in the core |
| --- | --- |
| Reading state | `intake_runs.progress jsonb`, at most 1 MiB, through `saveProgress(tx, …)`: cursor, `since`, mark, counts, tries, first refusal per object |
| Saved fields, pipelines, users, list of files | table `tenant.intake_source_info`, `kind` in `fields`, `pipelines`, `users`, `files`, by page; **not** in `progress` |
| Source, parameters, chosen objects | `intake_projects.source_kind = 'connector'`, `connection_id`, `source_config { source, params, objects }` |
| One function per source kind | `Collector` in the registry of `intake/collect.ts`; answers `done`, `again`, `paused` or `stopped` |
| Pausing on `signed_out`, `connection_off` | run state `paused`, code in `error_code`; still the project's one active run; cancelled after 30 days |
| Rows once | `stagePage(tx, …)`, upsert by `intake_rows.read_id` within project and object, not by run; `source_changed_at` |
| Start and end of an object | `beginObject(db, …)`, called until done, never on resuming; `endObject(tx, …)` |
| Commits | page and cursor in one `commitChange(ctx.db, …)`; `ctx.commit` only for the last write, as the reviewed Q40.337 says |
| Ids gone at the vendor | `intake_source_info`, `kind = 'deleted'` |
| Vendor account | `source_config.account`, `{ id, label }` or null |
| Going on after a pause | `intake.collect.start`, which answers the same run id |
| Limits | `too_many_rows` at `intake.rows`, `too_many_bytes` at `intake.staged_bytes`, both per project |

For `docs/design/part-40-documents.md` and TIMPU:

| Need | Name in the core |
| --- | --- |
| Stored-file kind | `file_objects.kind = 'intake_source'`; the file's row is in `tenant.intake_sources` |
| Accepted types | `SOURCE_TYPES` in `intake/uploads.ts`, with `reader: 'documents'`; the project's `source_kind` is `files` |
| Adding a file from the server | `addSource(db, actor, { projectId, name, bytes })` |
| Values | `intake_rows.cells`, an array in the order of `intake_objects.columns`; a shorter array ends in empty cells |
| Places | `intake_rows.places jsonb`, an array in the order of `cells`, each null or `{ place, from, unsure? }`; in `4002`, so it leaves `4050` |
| Row id | `read_id` null; identity is the plan's `sourceId` or the content |
| State, lines, estimate | `tenant.intake_documents` in `4050`, TIMPU's own |
| Run kind | `extract` for the job `intake.extract`, not `collect` with a phase; exact reading is in `intake.collect` |
| Setting | `documents.sends`, asked through `mayLeave`; `ai.sends` `off` and `names` act as `none` (D16 says `off` only) |
| Bundle | `SourceBundle.kind` `'document'`, added by TIMPU2; staging does not store it |

For `docs/design/part-40-settings.md`, TIMPCP and TIMPF:

| Need | Name in the core |
| --- | --- |
| Run kinds | `people` and `files` in `4000`, constraint `intake_runs_kind_check`. `4012` and the first lines of `4020` fall away; if they stay, their list must hold all eight kinds, else they would take `extract` away |
| Ledger | `pass` 3 and 4, `import_id` null; the same states |
| The added call at settling | `intake/settle.ts`, in the commit that settles; also reached by `settleRun` |
| Users, fields, pipelines, files of a platform | `tenant.intake_source_info` |
| Stored files | `intake_source` is the uploaded source; `intake_file` stays TIMPF's own kind |

All: KPI ids KIMP17 (silence) and KIMP1b are the core's; KIMP20 to 22 stay with the sources and
KIMP31 to 36 with the documents (as reviewed). The settings design (KIMP30 to 33) and the design of
changes (KIMP30 to 36, `part-40-changes.md`) use the same numbers for other things: they take KIMP40
to 43 and KIMP50 to 56. `intake_links.source_owner` is the one place for a source's owner.
