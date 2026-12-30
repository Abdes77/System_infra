# Part 40, the intake core on the server (tracks TIMPS1, TIMPS2 and TIMPS)

The detailed design of the piece `docs/design/part-40.md` section 5 calls TIMPS. That file is "the
part design" below; its decisions M1 to M15 hold except where section 11 corrects them. Checked
against `main` at `25c73fd5`, which holds T06C (pull request 71). The design of reading from
connected platforms, `docs/design/part-40-sources.md` ("the sources design", branch
`claude/part-40-design-sources`), was read at `54c24965` (its review), `docs/design/part-40-settings.md` ("the
settings design", branch `claude/part-40-design-settings`) at `e8772893`, and `docs/design/part-40-documents.md`
("the documents design", branch `claude/part-40-design-documents`) at `dcec5295` (its
review); section 10 says
how they meet. Reviewed independently: `docs/design/part-40-core-review.md`. Specs:
`autobuild/archive/TIMPS1/SPEC.md`, `autobuild/specs/TIMPS2/SPEC.md`, `autobuild/specs/TIMPS/SPEC.md`.

Words. *Staging*: the tables that hold the rows of a source before they are records. *Object*: one
table of the source (a sheet, a CSV file). *Run*: one piece of work of a project done by jobs.
*Link*: the row that says which record a source row became. *Ledger*: `tenant.intake_writes`, one
row per record write the intake asked for. *Command id*: the id a client gives a record write so
that it is done once (`docs/contracts/records.md` §6.14).

## 1. What this delivers, and what stays out

A person makes a project, uploads files, and the server reads them into staging, proposes which
column fills which field, shows what would happen without writing anything, writes the records
after one confirmation through T06C's import job, each row once and in an order where references
resolve, reports every source row as created, updated, unchanged or skipped with a reason, and can
take the whole import back. Imported records set off no workflow (and, when those tracks exist, no
webhook and no integration rule) unless the project asks for it.

Out, with the track that has it: new fields, types and choices, inviting people (TIMPC);
attachments (TIMPF); connected platforms (TIMPV*); matching rows to existing records by a field,
scheduled changes, cut-over (TIMPD2, TIMPD); documents (TIMPU); staff runs and learned profiles
(TIMPL); every screen (builder rule 16, section 7).

## 2. Decisions

**C1. Three tracks.** TIMPS1 holds every table, projects,
files, staging, the plan and the import mark. TIMPS2 holds undo. TIMPS holds the preview, the load
and the report. Only TIMPS calls T06C's code. TIMPS1 can start when TIMPK and TIMPR are in `main`;
TIMPS2 and TIMPS both start from TIMPS1 and touch no common file but one-line lists. Reason:
the work is 32 steps, two of the tracks run beside each other, and TIMPVW can begin to fill staging
after the first. Rejected: one track; splitting preview from load (they share the row step, C8).

**C2. A batch is one `tenant.imports` row of at most 1,000 rows, one at a time per run.** The part
design left this open (M5). The load writes, in one transaction, the import, its chunks, the ledger
rows and the event `job.records.import`; T06C's job does the rest. Reasons: T06C's import holds one
record type and one header; a reference can only be written once the record it points at exists or
has failed for good; and a short batch keeps a cancelled load short. Rejected: calling the
procedure `records.importStart` (it takes one CSV text of at most 5 MB, needs a request, and keeps
the command ids to itself); one long import with rows appended (T06C fixes `rows` at the start).
It rests on the queue `bulk` running one job at a time per workspace (`packages/db/src/queue.ts`):
a cancelled import goes on writing until its slice of 4 seconds ends, and only because
`intake.load`, `intake.undo` and `intake.sweep` wait for the same place do they never settle or undo
beside it. None of the three may move to another queue.

**C3. TIMPS changes no line of T06C's files.** What it needs is already there:

| Need | How it is met without a change |
| --- | --- |
| Start an import from a job | `packages/server/src/intake/hand-over.ts` inserts `tenant.imports` and `tenant.import_chunks` in the shape `importStart` writes (`header`; `lines` of `{ commandId, cells }`; 500 lines a chunk) and queues `jobEvent(RECORDS_IMPORT_JOB, { importId })`. The job reads nothing else |
| Know when it ended | Its terminal commits emit `records.import.done`, `records.import.fail` and `records.import.cancel`, each with `importId`. `intake.load` subscribes to the three |
| Know what each row became | The record's history: the row of `tenant.record_versions` with that command id gives `version` and `action` (§6.13, §6.14). `writtenBy(db, typeId, writes: { recordId, commandId }[])` is new in `@erp/records` (`store/written.ts`, beside `commandIdOf`; TIMPS1) and answers a map from command id to `{ version, action }`, reading by the key `(type, record)`. Not `tenant.command_log`: it is emptied after 14 days, and a restore keeps it while it rewinds the records, so it would name writes that are gone |
| Know why a row failed | `tenant.imports.errors` holds the first 100 with their row number; C9 gets the rest |
| Mark the records | The command id is in the record's history (C5) |

The insert repeats about 25 lines of `importStart`. Taking them out into a shared function would
change `procedures/csv.ts`, which T12D and TS9A change on unmerged branches (part design 13.3). A test hands a
batch to T06C's real job, so a change of the shape there fails here.

**C4. The intake gives every record its id before the write.** Each batch has an `id` column. The
preview gives a new row `newId()`, and a linked row the id of its record. So a reference is a known
id when its row is prepared, links need no lookup, and T06C's mode is always `upsert`: a record the
person can read is updated, any other id is created. An id of a deleted record cannot be created
again (`id_taken`, records.md §6.8), so undo removes links and the next preview gives new ids.

**C5. The import mark is the command id, not a new member of the event.** Every record write
carries the command id the ledger holds. `record_versions` keeps it (§6.13, §6.14), and
`commandIdOf(db, typeId, recordId, version)` of `@erp/records` reads it by primary key; workflows
already use exactly this to find the depth of a run (`depthOfWrite`,
`jobs/workflows-trigger.ts`). So:

```ts
// packages/server/src/intake/mark.ts
type NoiseKind = 'workflows' | 'notifications' | 'webhooks' | 'integrations' | 'ai';
interface ImportMark { projectId: string; runId: string; setsOff: ReadonlySet<NoiseKind> }
/** The mark of the write that made this version, or null for a write no import made. */
importMarkOf(db: TenantDb, w: { typeId: string; id: string; version: number }): Promise<ImportMark | null>
/** True when `kind` must not react to this write. */
isQuiet(db: TenantDb, w: { typeId: string; id: string; version: number }, kind: NoiseKind): Promise<boolean>
```

`importMarkOf` takes the command id, then the ledger row whose `command_id` or `undo_command_id`
is it, then the run's `sets_off`. Two reads by index, no record value. The ledger row counts only
when its `type_id` and `record_id` are those of the event, and, for `command_id`, when its `state`
is neither `open` nor `refused` and its `version` is null (not settled yet) or the event's. So an
id that was handed over and never used, or one used more than 14 days ago (the command log then
lets it be used again, §6.14), makes no other write quiet, even for somebody who learned it from an
export.

- Nothing of `records.md` §6.12 changes ("the payload of every event is `{ typeId, id, version }`"),
  nor the store, `commitChange`, `Actor` or T06C's job. A member in the payload would change that
  clause and pass through `recipientAccess`, `accessFor` and the store.
- There is no race: the ledger row is committed before the import can write the record, and undo
  commits its ids before it writes. The trigger's event exists only after the write.
- It cannot be set from outside, and it hides nothing but the noise: the write still goes through
  the store, with its rights, rules, audit entry and history. Ledger rows are written only by the
  intake's jobs, command ids are made there and no procedure answers one. A person who sends a command id of their own with
  `records.create` gets no ledger row, so their record is as loud as ever.
- It covers undo too: undo's writes have their own command ids in the same ledger.
- The audit entry needs nothing: T06C's job writes as the importer with the request id
  `records.import:<event id>`, so an imported write is told apart there already.
- `records.importCsv` and `records.importStart` used directly are **not** marked; what they set off
  today they set off tomorrow. Silencing them would change a thing customers use.

**C6. One place makes noise today.** Of the three jobs that subscribe to `record.*`,
`formula.recompute` and `records.links.apply` are bookkeeping and must run for imported records;
`workflows.trigger` is the only noise. Notices, e-mails, connector calls and approvals about
records come only from workflow steps; no notification kind and no AI task listens to record
events. So the mark is read in one file. In `runTrigger` of
`packages/server/src/jobs/workflows-trigger.ts`, directly after
`if (matches.length === 0) return;`:

```ts
if (await isQuiet(ctx.db, payload, 'workflows')) return;
```

plus its import line. There, and not at the top: a tenant without a matching workflow pays nothing.
Returning without a commit makes the runner close the event, as for no match. TINT changes another
part of that file (it exports `payloadOf`), so both sides merge.

What stays loud on purpose, because it is bookkeeping: formulas, links, unique values, numbers,
search, indexes, counts and the change feed. The CRM template ships no workflow today; one it ships
later is a workflow like any other.

Later consumers call `isQuiet` first thing: T09E's `webhooks.fanout` with `webhooks` (before a
delivery row exists, else a paused endpoint would send it later), TINT's `integrations.plan` with
`integrations` (on TINT's branch it takes `record.*` and would push every imported record to the
outside service). Whoever merges second adds the line: TIMPS1S09 looks whether
`packages/server/src/integrations/jobs.ts` or the webhook fan-out is in `main` and adds it there
with a test; if not, the chain session puts it into that track's spec (section 11).
`notifications` and `ai` are accepted and have no reader today. A workflow on a
schedule that looks for records will find imported ones; no mark can or should hide them.

**C7. What sets off things is chosen per project, default nothing.** `setsOff` is a list of
`NoiseKind`; each run keeps a copy, so changing the project later does not change records already
on their way. No extra right is needed to switch one on: a person who may create the records by
hand sets off the same things by hand.

**C8. Preview and load use one function per row.** `prepareRow` (section 5.4) applies the plan,
resolves references, people and choices, and gives T06C's cells. The preview then judges the cells
with T06C's own `readHeader`, `readRow` and `dryCheck`; the load hands the same cells over. So a
preview cannot promise what the writer reads differently. What only the store can judge (unique
values, record rules, conditions on a record) is found at the load and reported there; the answer
of `preview.get` says so (`mayStillRefuse: true`).

**C9. Every skipped row has a reason, although T06C keeps 100 errors an import.** After a batch, a
row whose command id is in its record's history is written; a row named in `errors` (row 2 or
higher; 0 and 1 speak of the whole file) is skipped with that reason;
any other row stays open and goes into the next batch with the same command id. A batch that ends
`done` settles at least one row, or its open rows are closed as `refused`, so the load always ends.
Cost: a batch of 1,000 rows that all fail with one error each is handed over ten times; nothing is
written twice. Rejected: a larger error list in T06C (a changed answer of `importStatus`).

**C10. Empty cells.** T06C reads an empty cell as "no value": on a create it suppresses the field's
default (§6.8), on an update it clears the field. So a batch leaves a column out of its header when
(a) the row is new, the cell is empty and the field has a `defaultValue`; or (b) the row is an
update and the value was dropped for an issue. Rows with different columns left out go to different
batches. Any other empty cell of an update clears the field: the source says it is empty now.

**C11. A repeated import never overwrites a person's work by default.** A link holds the hash of
the last imported cells and the record's version after that write. Same hash: `unchanged`, nothing
is written. Another version than the link's: the record was changed here since; the row is skipped
as `changed_here` unless the project's `onChangedHere` is `overwrite`. A linked record the person
cannot read or that is gone: skipped as `record_gone`, never created a second time.
The version is compared when a batch is prepared. T06C's job then updates the record at the version
it finds, so an edit made between the hand-over and the row's write (at most the time of one batch)
is not seen; fields the import does not carry keep the edit, the others get the source's value.
Settling sees it (the version written is not the link's plus 1) and counts it as the row issue
`changed_during`; the edit stays in the record's history.

**C12. Rows without an id of their own get one from their content.** With no `sourceId` in the
plan the key is `h:<sha256 of the raw cells>:<n>`, `n` counting equal rows from 1. The same file
twice creates nothing twice; a corrected row is a new row. Two equal rows in one file make two
records, and the preview counts them (`identical_rows`). With a `sourceId`, a value that occurs
twice keeps the last row; the others are skipped as `duplicate_source_id`. The plan of the part
design has no merge rule, so M7's "merged by the plan's rule" is this fixed rule in version 1.

**C13. The owner of an imported record is the importer.** The store has no way to set `owner_id`
(it is always the actor, §6.8). A plan field `{ system: 'ownerId' }` is therefore kept as
`source_owner` on the link (M10) and counted in the preview as `owner_kept_for_later`. A mapped
`user` field of the type does work, by e-mail among the workspace's members. This is settled: the
link is the one place for the source's owner, and no track of the core sets `owner_id`. Rejected: a
field of the intake's own on the record (a second truth, in the customer's types); writing
`owner_id` past the store (`CLAUDE.md`); writing as the owner (it would forge the audit entry).
One consequence people must be told: a role that sees "own records only" sees none of the imported
records until the settings design's `setRecordOwner` (TIMPCO, a frozen clause with its own review) and the
runs of kind `people` (TIMPCP) hand them over after the load. Another follows: undo acts with the
importer's rights, so a record handed over to somebody else is kept as `forbidden` when the
importer's role may delete only its own.

**C14. What the workspace lacks is left out only when the person says so.** A plan may name new
types, new fields and new options. TIMPC creates them. Until the plan names none, `load.start`
answers `CONFLICT` `configuration_needed`, unless the person confirms `leaveOut: true`: then an
object with a new type is not loaded, a new field is not written, and a value for a new option is
dropped with the row issue `needs_option`. The preview counts all three.

**C15. A file is uploaded like an attachment, but is a kind of its own.** `tenant.file_objects`
with `kind = 'intake_source'` (the column has no check constraint). The existing code for
attachments always asks for `kind = 'attachment'`, so such a file can never be put on a record,
downloaded, or swept after 24 hours. `intake.collect` asks the malware scanner (`scanFile`) itself
before it reads a byte. So `procedures/files.ts`, `jobs/file-jobs.ts` and `files/detect.ts` are not
touched. There is no way to download the file again.
The accepted types are one list, `SOURCE_TYPES` in `intake/uploads.ts`: per extension its media
types and its reader, `tables` or, once TIMPU adds its entries, `documents`. A project of documents
has the `source_kind` `files`, since one project may hold both; `intake.collect` scans every file and
then calls its reader.

**C16. At most 25 MB a file.** The object store refuses more in both its forms
(`MAX_ATTACHMENT_BYTES`, `adapters/object-store.ts`). The key `intake.file_bytes` may lower it.
The reader's own limit of 50 MB (part design 14.2) stays; reaching it needs a change of the object
store that no one has asked for: a 25 MB zip holds far more than 250,000 rows of text.

**C17. A project is seen by the person who made it, and no one else.** As T06C's imports: another
member, an administrator included, gets `NOT_FOUND`. Staging holds raw personal data of a source
system before any field rule applies to it, so it follows no role. Staff help comes with TIMPL.

**C18. Preparing never needs a right the writer does not check.** The feature key and membership
open the module. Each object of a plan needs the right to create or to update its type (`mayImport`
of T06C); every row is judged by the store with the person's roles at that moment. No new grant.
Rejected: a grant "may import": the same person can already import a CSV of every type they may
create (`records.csv`).

**C19. Undo keeps whatever something else leans on.** Undo goes through the ledger newest first.
A created record is deleted only if its version is still the one the import left and no live record
points at it. Newest first means that a deal goes before its company, so a pointer that is still
there belongs to a record the undo keeps or did not make. Consequence: with nothing pointing at the
record, the `clear` and `cascade` delete rules find nothing to do, so undo changes no record the
import did not write and leaves no deal without its company. The question is asked directly before
the delete, not inside its transaction: a pointer another person saves in that moment meets the
same delete rules as after a delete by hand. What is kept is listed with its reason.

**C20. Raw data goes 30 days after the last activity.** The part design says "after the project
ends", and a project nobody closes would never end. `touched_at` moves with every call that
changes the project and with every run. The sweep deletes staging and files 30 days after it, and
the ledger of a run 30 days after that run finished: so long can it be undone. Links and run
counts stay until the project is removed.

## 3. Data

Nine tables in four files of `packages/db/migrations/tenant/`, all in TIMPS1.
`4004` to `4009` stay free for repairs. Every table: `tenant_id uuid not null` first in the primary
key, `select tenant_fn.protect('tenant.<name>')`, the default grants. No online step: all tables
start empty, and nothing of an existing tenant changes.

**`4000_intake_projects.sql`**

`tenant.intake_projects`, key `(tenant_id, id)`, index `(tenant_id, owner_user_id, touched_at)`:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid not null` | `newId()` |
| `name` | `text not null` | 1 to 100 characters |
| `owner_user_id` | `uuid not null` | who made it; every run acts as this person |
| `source_kind` | `text not null` | check in `('files','connector')`; TIMPS1 writes `files` only |
| `connection_id` | `uuid` | for TIMPVW; null for `files` |
| `source_config` | `jsonb not null default '{}'` | for TIMPVW: `{ source, params, objects, account }`: the source's key, its parameters, the objects chosen, and the vendor account behind the connection, `{ id, label }` or null where the vendor has none. `account` is set once, before the first page; another account pauses the run and needs a project of its own, since ids and links of two companies would mix |
| `state` | `text not null default 'open'` | check in `('open','closed','removing')` |
| `options` | `jsonb not null default '{}'` | section 4.2 `ProjectOptions` |
| `plan` | `jsonb` | `IntakePlan`; null until proposed or saved |
| `plan_open` | `jsonb not null default '[]'` | what the proposal left open |
| `plan_to_ask` | `jsonb not null default '[]'` | TIMPA's `stillToAsk`: tables with open columns the model was not asked about yet; emptied by a new collect and by a new proposal |
| `plan_version` | `int not null default 0` | +1 on every save |
| `preview_run_id` | `uuid` | the finished preview that belongs to plan and staging as they are; null when either changed |
| `created_at`, `touched_at` | `timestamptz not null default now()` | |

`tenant.intake_runs`, key `(tenant_id, id)`; index `(tenant_id, project_id, created_at)`; unique
index `(tenant_id, project_id) where state in ('queued','running','paused')` (one run at a time); unique
index `(tenant_id, batch_import_id) where batch_import_id is not null`:

| Column | Type | Notes |
| --- | --- | --- |
| `id`, `project_id` | `uuid not null` | |
| `kind` | `text not null` | check in `('collect','preview','load','changes','undo','extract','people','files')`, one kind for one job, so that the sweep and `runs.cancel` know which topic to queue; `changes` is TIMPD's, `extract` (a document read by the model) is TIMPU's, `people` (owners and person fields after a load) is TIMPCP's, `files` (attachments after a load) is TIMPF's. The constraint is named `intake_runs_kind_check`; a later migration widens it by dropping and adding it |
| `state` | `text not null default 'queued'` | check in `('queued','running','paused','done','failed','cancelled')`. `paused`: a read that waits for a person, for example to sign in again; `collect.start` lets it go on; only TIMPVW sets it, with the reason in `error_code`. A paused run is cancelled at once; the sweep cancels it after 30 days without activity and never calls it `stalled` |
| `phase` | `text not null default ''` | the step a run stands at (section 5) |
| `cursor` | `jsonb not null default '{}'` | where a run of the core goes on; the rule under this table |
| `progress` | `jsonb not null default '{}'` | the state of reading a source page by page. TIMPVW: per object cursor, `since`, mark, counts, tries, first refusal; **not** the saved fields (see `intake_source_info`). The sweep empties it with the staging, but for `since` and mark |
| `cancel_requested` | `boolean not null default false` | |
| `plan`, `plan_version` | `jsonb`, `int` | a load keeps the plan it wrote with |
| `sets_off` | `text[] not null default '{}'` | C7; check: a subset of the five kinds |
| `leave_out` | `boolean not null default false` | C14 |
| `counts` | `jsonb not null default '{}'` | `RunCounts`, section 4.2: names of tables and columns, numbers and codes, never a value of a row |
| `error_code` | `text` | at most 64 characters |
| `batch_import_id` | `uuid` | the `tenant.imports` row the load waits for |
| `undoes_run_id`, `undone_by_run_id` | `uuid` | |
| `created_at`, `started_at`, `progress_at`, `finished_at` | `timestamptz` | |

**`4001_intake_sources.sql`**

`tenant.intake_sources` (uploaded files), key `(tenant_id, id)`, index `(tenant_id, project_id)`:
`project_id`, `file_id uuid not null` (the `file_objects` row), `name text not null`, `size bigint
not null`, `state text not null default 'uploading'` check in `('uploading','uploaded','staged',
'failed')`, `error_code text`, `notices jsonb not null default '[]'` (`ReadNotice[]`, at most 100),
`asked_scan_at timestamptz`, `created_at`.

`tenant.intake_objects`, key `(tenant_id, project_id, object_no)`, unique `(tenant_id, project_id,
object_key)`: `object_no int not null` (from 1, never used again in a project), `object_key text
not null` (1 to 200 characters; what the plan calls `source`), `source_id uuid`, `name text not
null` (the reader's table name), `columns jsonb not null`, `signature text not null`
(`signatureHash`), `rows int not null default 0`, `profiles jsonb not null` (`ColumnProfile[]`),
`bytes bigint not null default 0` (of `cells` and `places` as text), `state text not null` check in
`('staging','ready','stale')`, `level int` (set by the preview). Only `ready` objects are proposed,
previewed and loaded.

*The one rule for `cursor`, `progress` and `counts`:* a JSON object of ids, numbers, codes, a vendor's
cursors and marks, and names of tables and columns; never a value of a row or a text of a document.
`cursor` and `progress` have at most 1,048,576 bytes as JSON (`saveProgress(tx, …)` of
`intake/store.ts` refuses more) and no procedure answers them.

`tenant.intake_source_info` (what a connected source says about itself), key `(tenant_id,
project_id, kind, object, seq)`: `kind text not null` check in `('fields','pipelines','users',
'files','deleted')`, `object text not null default ''`, `seq int not null` (the page), `items jsonb not
null`, `run_id uuid not null`, `created_at`. TIMPS1 makes the table and the clean-up; TIMPVW fills
it; TIMPC, TIMPCP and TIMPF read it. `deleted` holds the ids of an object's rows that the source
reports as gone, a list of texts a page; an id that also comes as a row in the same run is a row. The
core does nothing with them; TIMPD reads them. Why not in `progress`, as the sources design asked: `progress` is
written again with every page, and 300 objects of up to 500 fields would be written with it; and
the users of the old system are personal data, which a run must not hold and which has to go with
staging after 30 days.

*Keeping the same object across files.* A table's key is its name. When a new table's name is not
known in the project but its signature equals that of exactly one object, it takes that object's
key and replaces its rows. So `contacts-december.csv` after `contacts-november.csv` updates and
does not duplicate.

**`4002_intake_rows.sql`**

`tenant.intake_rows`, key `(tenant_id, project_id, object_no, row_no)`:

| Column | Type | Notes |
| --- | --- | --- |
| `project_id` | `uuid not null` | |
| `object_no`, `row_no` | `int not null` | `row_no` from 1, the row's place in its table |
| `cells` | `jsonb not null` | array of text or null in the order of the object's `columns`; a shorter array ends in empty cells, since a document may add a column while it is read (`columns` grows only at its end, and only in state `staging`) |
| `places` | `jsonb` | where each value was read from, for documents only, else null: an array in the order of `cells`, each null or `{ place, from, unsure? }` of the documents design; a shorter array ends in nulls. Never a value |
| `read_id` | `text` | what makes a page that is read twice write its rows once. The vendor's id, in the form of `source_key`; null for files. For documents too: a piece has the same id in two documents of one shape, and their rows are written once because rows and state go in one commit |
| `source_changed_at` | `timestamptz` | what the vendor says; null for files |
| `source_key` | `text` | `read_id` when the project's `source_kind` is `connector`; else `i:<id>` (or `s:<sha256>` when the id is over 200 characters) or C12's `h:` form; set by the preview |
| `outcome` | `text` | check in `('create','update','unchanged','skip')`; what the preview decided |
| `reason` | `text` | the code of a skip |
| `issues` | `jsonb not null default '[]'` | `{ field, column, code }[]`, at most 20; no value |
| `record_id` | `uuid` | C4 |
| `result` | `text` | check in `('created','updated','skipped')`; null while open |

*How big it gets.* 250,000 rows of 10 columns with 20 characters a cell are about 100 MB with the
indexes (an estimate; TIMPS1S06 measures it). Preview and load write each row up to three times, so
the table may hold about three times that until the database has cleaned up. A row count alone does
not bound it: one file may unpack to 500 MB. Hence the limit `intake.staged_bytes` (4.4), by the sum
of `intake_objects.bytes` of the project, with the code `too_many_bytes`.

Indexes: unique `(tenant_id, project_id, object_no, read_id) where read_id is not null`, so that a
page of a vendor read twice is an upsert; `(tenant_id, project_id, object_no, source_key)`; `(tenant_id, project_id, object_no,
row_no) where result is null and outcome in ('create','update')`.

`tenant.intake_keys` (references by another column than the id), key `(tenant_id, project_id,
object_no, column_no, key_hash, row_no)`: `key_hash text` is the SHA-256 of the cell trimmed,
lower-cased, inner white space as one space. It exists because an index over text of any length
fails above about 2,700 bytes.

**`4003_intake_links.sql`**

`tenant.intake_links`, key `(tenant_id, project_id, source_object, source_key)`, index
`(tenant_id, type_id, record_id)`: `source_object text not null` (the object key), `source_key
text not null`, `type_id uuid not null`, `record_id uuid not null`, `record_version int not null`
(after the intake's last write), `content_hash text` (SHA-256 over the project id and the handed
cells; null forces a write), `source_owner text` (at most 254 characters, C13), `source_changed_at
timestamptz` (TIMPV1, TIMPD), `run_id uuid not null`.

`tenant.intake_writes` (the ledger), key `(tenant_id, command_id)`; index `(tenant_id, run_id,
seq)`; unique index `(tenant_id, undo_command_id) where undo_command_id is not null`; index
`(tenant_id, import_id) where import_id is not null`:

| Column | Type | Notes |
| --- | --- | --- |
| `command_id` | `uuid not null` | the id the record write claims |
| `run_id` | `uuid not null` | the load |
| `seq` | `bigint not null` | from 1 in the order of the hand-over |
| `import_id`, `line` | `uuid`, `int` | the batch and the 0-based line in it |
| `object_no`, `row_no` | `int not null` | |
| `pass` | `smallint not null default 1` | 1 the row, 2 its references to its own object, 3 owner or person field (TIMPCP), 4 files (TIMPF). For 3 and 4 `import_id` and `line` are null, and `object_no` and `row_no` 0 when staging is gone |
| `type_id`, `record_id` | `uuid not null` | |
| `source_object`, `source_key` | `text not null` | the link |
| `state` | `text not null default 'handed'` | check in `('open','handed','written','refused','undone','kept')` |
| `action` | `text` | `create` or `update`; from the record's history |
| `version` | `int` | the record's version after the write |
| `undo_command_id` | `uuid` | set before undo writes |
| `kept_reason` | `text` | why undo kept it |

Restore manifest (`packages/db/src/tenant-tables.ts`): `intake_projects`, `intake_runs`,
`intake_sources`, `intake_links`, `intake_writes`: `restore`; `intake_objects`, `intake_rows`,
`intake_keys`, `intake_source_info`: `transient`. In this repository `transient` means that a restore neither copies nor
empties the table. So a restore needs a hook: `registerRestoreReplay({ name: 'intake.stop' })` in
`packages/server-admin/src/restore/intake.ts`, imported by
`packages/server-admin/src/jobs/tenant-restore.ts` (nothing registers a hook today), with the entry
`intake_runs: 'intake.stop'` in `REPLAY_REQUIRED` of `restore/replay.ts`, so that a restore without
the hook is refused. The hook:

- sets active runs to `failed` with `error_code` `restored`; the sweep or the next preview settles
  their ledger rows (5.4) from the history, which the restore rewound together with the records;
- clears every `preview_run_id`, sets every object to `stale` and every source in state `staged`
  back to `uploaded`, so that the person can collect the files again. A file whose bytes went after
  the snapshot ends `failed` with `file_gone`.

The sweep deletes the rows of a `stale` object, and rows whose project does not exist (one made
after the snapshot). `transient` tables are also left out
of the staff export; the raw source is the customer's own file.

## 4. Server and API

### 4.1 Files

| File | Track | Holds |
| --- | --- | --- |
| `packages/server/src/intake/store.ts` | TIMPS1 | reading and changing projects, runs, objects; the owner check `ownProject` |
| `intake/targets.ts` | TIMPS1 | `targetsFor(access)`: `TargetType[]` from the person's schema and policy |
| `intake/uploads.ts`, `intake/collect.ts`, `intake/stage.ts` | TIMPS1 | uploads; the collector per source kind, with the one for files; writing staging. The folder `intake/sources/` beside them is TIMPV1's |
| `intake/plan.ts` | TIMPS1 | `checkPlan`, the proposal |
| `intake/mark.ts` | TIMPS1 | C5 |
| `intake/settle.ts` | TIMPS1 `settleRun` and `ledgerOf`; TIMPS the rest | 5.4, "One end for every run" |
| `packages/records/src/store/written.ts` | TIMPS1 | `writtenBy` (C3) |
| `intake/settings.ts` | TIMPS1 | the module setting |
| `intake/jobs.ts` | TIMPS1; one line each from TIMPS and TIMPS2 | `registerIntakeJobs()` |
| `jobs/intake-collect.ts`, `jobs/intake-sweep.ts` | TIMPS1 | jobs |
| `intake/rows.ts`, `intake/preview.ts`, `intake/hand-over.ts`, `intake/report.ts`, `jobs/intake-preview.ts`, `jobs/intake-load.ts` | TIMPS | |
| `intake/undo.ts`, `jobs/intake-undo.ts` | TIMPS2 | |
| `packages/api-contract/src/contract/intake/` | `index.ts`, `projects.ts`, `files.ts`, `plan.ts` TIMPS1; `load.ts` TIMPS; `undo.ts` TIMPS2 | contracts |
| `packages/server/src/procedures/intake/` | the same split | handlers |

### 4.2 Shapes

```ts
interface ProjectOptions {
  defaultCountry?: string;      // two letters; for phones without a country
  defaultCurrency?: string;     // ISO 4217
  zone?: string;                // IANA; default the workspace's, else 'UTC'
  setsOff: NoiseKind[];         // default []
  onChangedHere: 'skip' | 'overwrite';   // default 'skip'
}
interface RunCounts {
  objects: Record<string /* object key */, {
    rows: number; create: number; update: number; unchanged: number; skip: number;
    created: number; updated: number; skipped: number;
    reasons: Record<string, number>;     // code of a skip -> rows
    issues: Record<string, number>;      // code of a dropped value -> values
    identicalRows: number;
  }>;
  totals: { object: string; fieldKey: string; currency: string; source: number; written: number | null }[];
  noHome: { objects: { object: string; rows: number; reason: 'not_in_plan' | 'needs_new' }[];
    columns: { object: string; column: string; filled: number; reason: 'not_in_plan' | 'needs_new' }[];
    options: { object: string; column: string; distinct: number; count: number }[] };
  undo?: { removed: number; restored: number; kept: Record<string, number> };
}
type RunView = { id; kind; state; phase; done: number; total: number; counts: RunCounts;
  errorCode: string | null; createdAt; startedAt; finishedAt; undoneByRunId };
```

### 4.3 Procedures

Contract meta of all: `feature: 'intake.core'`, `scope: 'tenant'`, no grant, not public; `effect`
`read` or `change` as given. Any id that is not of a project of the caller is `NOT_FOUND`. Every
procedure with the effect `change` answers `FORBIDDEN` for a read-only preview of the configuration
or a preview as roles (`readOnlyPreview`, `procedures/preview-guard.ts`): the job would act with the
person's real rights, not with the previewed ones. Money
sums are whole minor units.

| Procedure | Effect | Input | Output and refusals | Track |
| --- | --- | --- | --- | --- |
| `intake.projects.create` | change | `{ name, options? }` | `{ projectId }`; `VALIDATION` `too_many_projects` (`intake.projects` open ones in the workspace) | TIMPS1 |
| `intake.projects.list` | read | `{ cursor?, limit? }` (1 to 100, default 25) | own projects, newest `touchedAt` first: `{ projects: { id, name, state, createdAt, touchedAt, activeRun, lastRun }[], nextCursor }` | TIMPS1 |
| `intake.projects.get` | read | `{ projectId }` | the project, its options, sources (`state`, `errorCode`, `notices`), objects (`key`, `name`, `columns`, `rows`, `state`), `planVersion`, runs (the newest 50 `RunView`) | TIMPS1 |
| `intake.projects.update` | change | `{ projectId, name?, options?, state?: 'closed' }` | the project; a change of an option other than `setsOff` clears `preview_run_id`; `CONFLICT` `run_active` | TIMPS1 |
| `intake.projects.remove` | change | `{ projectId }` | `{ state: 'removing' }`; queues the sweep for it; the records stay, undo is gone; `CONFLICT` `run_active` | TIMPS1 |
| `intake.files.start` | change | `{ projectId, name, size, sha256 }` | `{ sourceId, upload: { url, method, headers }, expiresAt }`; extensions `csv`, `tsv`, `txt`, `xlsx`, `vcf`, `json`, `zip`, else `file_type` (the list is `SOURCE_TYPES`, C15); `file_size`; at most 20 sources a project (`too_many`); `CONFLICT` `files_not_configured` | TIMPS1 |
| `intake.files.complete` | change | `{ projectId, sourceId }` | `{ state }`; compares size and hash with the store as `files.uploadComplete` does; a mismatch is `file_content` and the bytes go | TIMPS1 |
| `intake.files.remove` | change | `{ projectId, sourceId }` | `{}`; its objects become `stale` | TIMPS1 |
| `intake.collect.start` | change | `{ projectId }` | `{ runId }`; when the active run is `paused`, that run is set to `queued`, its topic is queued and its own id is answered: it goes on from `progress`. `CONFLICT` `run_active`, `nothing_to_collect` | TIMPS1 |
| `intake.runs.get` | read | `{ projectId, runId }` | `RunView` | TIMPS1 |
| `intake.runs.cancel` | change | `{ projectId, runId }` | `RunView`; a finished run stays as it is; the run's own topic is queued again, so that a run whose event was lost ends too | TIMPS1 |
| `intake.tables.get` | read | `{ projectId, object, rows?: 0 to 20 }` | columns, `ColumnProfile[]`, that many first rows | TIMPS1 |
| `intake.plan.get` | read | `{ projectId }` | `{ plan, planVersion, open, issues: PlanIssue[], targets: TargetType[], needs }`; `needs` counts new types, fields and options | TIMPS1 |
| `intake.plan.propose` | change | `{ projectId, expectedVersion, useAi: boolean, goOn?: boolean }` | as `plan.get` plus `source: 'profile' \| 'rules' \| 'rules+ai'` and `stillToAsk`; the client calls again with `goOn: true` until it is empty (5.2); `CONFLICT` `version`, `run_active`, `nothing_staged` | TIMPS1 |
| `intake.plan.save` | change | `{ projectId, expectedVersion, plan }` | as `plan.get`; `VALIDATION` with every issue of level `error`, nothing saved | TIMPS1 |
| `intake.preview.start` | change | `{ projectId, planVersion }` | `{ runId }`; `CONFLICT` `version`, `run_active`, `no_plan`, `nothing_staged` | TIMPS |
| `intake.preview.get` | read | `{ projectId, object?, outcome?, reason?, cursor? }` | counts, totals, `quota: { create, used, limit }`, `mayStillRefuse: true`, `estimatedSeconds`, `needs`, `noHome` (5.3), and per object 20 examples at a time: `{ rowNo, outcome, reason, issues, values }` | TIMPS |
| `intake.load.start` | change | `{ projectId, previewRunId, confirm: { updates: string[], leaveOut: boolean } }` | `{ runId }`; refusals in 5.4 | TIMPS |
| `intake.report.get` | read | `{ projectId, runId }` | `RunView` with `totals` filled, and `noHome` as at the load | TIMPS |
| `intake.report.skipped` | read | `{ projectId, runId, cursor? }` | `{ csv, rows, nextCursor }`, at most 5,000 rows a page | TIMPS |
| `intake.undo.start` | change | `{ projectId, runId }` | `{ runId }`; refusals in 5.6 | TIMPS2 |
| `intake.undo.kept` | read | `{ projectId, runId, cursor? }` | `{ kept: { typeId, recordId, reason }[], nextCursor }`, 100 a page, only records the person may read now (`getMany`), the rest as a number | TIMPS2 |

*Lists each procedure enters* (`docs/HOWTO.md`): the table of `docs/ARCHITECTURE.md` section 10,
`packages/server/test/isolation-inputs/intake.ts`, the read list of
`packages/server/test/billing-stage/matrix.test.ts`.

### 4.4 Feature key, limits, setting, notice

- **Feature key** `intake.core`, off. It needs `records.csv` as well, whose job writes the rows:
  without it `load.start` answers `CONFLICT` `imports_off`.
- **Limits**: a file of their own, `packages/config/src/intake-limits.ts`, with
  `intakeLimitsOf(limits)`, read as every limit is (`limitOr`: a whole number of 0 or more, 0 allows none, else the default):
  `intake.rows` 250,000 staged rows a project; `intake.projects` 20 open projects a workspace;
  `intake.file_bytes` 26,214,400 a file, never above it; `intake.staged_bytes` 524,288,000 bytes of
  staged cells a project (section 3). (One table never passes 250,000 rows, the
  reader's own limit; a raised `intake.rows` helps a project with several tables.) They hold in both modes of T06C, like
  `import.rows`. Not in `fair-use.ts`: these are limits of one module, not of the workspace's use. Staff
  raise one with `overrides.setLimit`, which takes any key.
- **Quotas**: `checkQuota(ctx, 'records.count', rows to create)` in `load.start` (TIMPS); `meta.quota: 'storage.bytes'` on `intake.files.start` with its line in
  `QUOTA_SITES`.
- **Setting**: module `intake`, key `ai.sends`, a choice, default `examples`, `tenantEditable`,
  scopes `preset` and `tenant`, listed in `MODULE_SETTINGS`:

  | Value | What leaves for the AI provider | TIMPA's `samples` |
  | --- | --- | --- |
  | `off` | nothing; the rules alone propose | not called |
  | `names` | table and column names, the kind of each column | `none` |
  | `examples` | also at most 5 values a column, 80 characters each | `examples` |
  | `rows` | also at most 20 whole rows a table | `rows` |

  It is the master for everything of an import. TIMPU's setting `documents.sends` (`all`, `text`,
  `none`) says what leaves of a document, and counts only when `ai.sends` is `examples` or `rows`:
  with `off` nothing leaves, and with `names` no value may, which a document's text is full of. Both
  then act as `none`. One function answers it, `mayLeave(…)` of `intake/settings.ts`, asked at every
  estimate, start and slice. An administrator (grant `customize`) changes it with `settings.module.set`. The person who
  imports may only ask for less (`useAi: false`).
- **Notices** (`notifications/kinds.ts`): `intake.finished` and `intake.failed`, feature
  `intake.core`, inbox on, e-mail and push off; sent to the project's owner in the commit that ends
  a load or an undo, `subject: { projectId, runId }`, `dedupeKey: intake:<runId>`.

### 4.5 Jobs

All on queue `bulk` (one run at a time per workspace, 20 seconds a run), feature `intake.core`,
started by their own topic `job.<name>` with `{ runId }`; the tenant comes from the run of the job.

| Job | Started by | Track |
| --- | --- | --- |
| `intake.collect` | `collect.start` | TIMPS1 |
| `intake.preview` | `preview.start` | TIMPS |
| `intake.load` | `load.start`; `records.import.done`, `.fail`, `.cancel` | TIMPS |
| `intake.undo` | `undo.start` | TIMPS2 |
| `intake.sweep` | once a day (feature `core`, so that a workspace that lost the module is cleaned too); `projects.remove` | TIMPS1 |

Rules for all of them (`docs/HOWTO.md`, "Do bulk work in slices"): work at most `SLICE_MS`; go on
with `again`; progress with `commitChange(ctx.db, …)` guarded by a lock on the run row and its
cursor; `ctx.commit` only for the last write for an event, because it closes the event. A job of a
run names the account `drops`: while the account is not open (`accountOpen`) its event is recorded
done, `dropped` notes that on the run (`asked_at`), and the first `intake.sweep` after the opening
sends it again (5.4). A slice whose account closed after the runner had asked answers `again` after
900 s and writes nothing. The person's access
is built anew in every slice with `recipientAccess`; null ends the run `failed` with `no_access`.
On `ctx.lastAttempt` an error ends the run `failed` with `internal`.
Every `commitChange` needs an event (`packages/db/src/write-path.ts`): the intake's own are
`intake.project.changed { projectId }` and `intake.run.changed { projectId, runId, state }`, ids and
codes only; nothing subscribes to them. Audit actions are named `intake.<object>.<verb>`. A failed or cancelled run
leaves what it wrote; it is not resumed: a new preview finds the links and goes on with the rest.
`SLICE_MS` and `BULK_BATCH_ROWS` come from `limits/bulk.ts`; a job says where it goes beyond them
(reading a file again costs up to 5 s, so `intake.collect` works up to 12).

**The long jobs yield.** `bulk` runs one job at a time per workspace, so an import must never hold the
place. Every job of the intake, those of later tracks too (`intake.extract`, `intake.people`,
`intake.attachments`), does one bounded slice, always under the runner's 20 seconds
(`packages/jobs/src/run.ts:61`), saves, and answers `again`. `again` queues a new job, and the queue
hands out the oldest first (pg-boss: priority, then `created_on`), so an export or import that waits
runs before the intake's next slice. It waits for at most one slice of each run that is active. A
wait (a scan, a vendor's pace, a model that is away) is `again` with seconds, never a sleep in the
slice; one model turn is one slice. A load yields between batches as well, since the batch itself is
T06C's sliced job. TIMPS1S06 proves it: an export queued during a collect ends before the collect.

## 5. How each run works

### 5.1 Collect

`jobs/intake-collect.ts` picks one function by the project's `source_kind` from the registry in
`intake/collect.ts`:

```ts
type Collector = (c: { ctx: JobContext; run: IntakeRun; project: IntakeProject }) =>
  Promise<{ state: 'done' } | { state: 'again'; afterSeconds: number }
    | { state: 'paused' | 'stopped'; code: string }>;
```

TIMPS1 registers `files`; TIMPVW registers `connector`. A kind without a collector fails the run
with `source_not_available`. `done` ends the run, `stopped` fails it, `paused` leaves it active until
the person calls `collect.start` again (4.3). A collector writes a page and `progress` with
`commitChange(ctx.db, …)`, never `ctx.commit`, which would close the event before the next page. The rest of this section is `files`.

For each source in state `uploaded`, oldest first:

1. Ask `scanFile({ tenantId, fileId })`. `pending`: `again` after `scanDelaySeconds(...)`
   (`jobs/file-jobs.ts`), for at most 24 hours, then `scan_failed`. `infected`: the bytes are
   removed, `failed`, `infected`. `clean`: `file_objects.status` becomes `clean`.
2. `objectStore().read(...)` and `readSource({ bytes, fileName, limits: { maxRows: intake.rows } })`.
   A refusal is the source's `error_code`; the other sources go on. When it refuses all, the run is
   `failed` with `no_source_read`.
3. The rows and bytes of all tables plus those staged for objects that are not replaced must fit
   `intake.rows` and `intake.staged_bytes`, else `too_many_rows` or `too_many_bytes` and nothing of
   the source is staged.
4. Per table: the object's key (section 3), its `profiles` from `detectColumns`, state `staging`;
   the old rows of a replaced object deleted 20,000 at a time; the new rows inserted 1,000 a
   statement, 5,000 a commit, for up to 12 seconds a run; then `ready`. A run that goes on reads the
   file again and continues at `{ sourceId, table, rowNo }` (reading takes at most 5 seconds,
   KIMP10).
5. A cell loses the character NUL and halves of broken surrogate pairs (`toWellFormed`), which
   `jsonb` refuses; the source gets the notice `characters_removed`.
6. A table with the column `erp_import_problem` is a file of skipped rows (5.5): that column is
   dropped and every cell goes through `restore`, which takes the export's quote off again.

A new collect clears `preview_run_id` and leaves the plan; a plan that names a column that is gone
shows it as `unknown_column`.

### 5.2 The plan

`targetsFor(access)` lists the types the person may create or update, without hidden fields; a
computed, numbered or read-only field has `writable: false`; `concepts` come from TIMPP's bindings
when that track is in `main`. `checkPlan` is `planSchema`, `planIssues`, and what only the server
knows: `match_by_field_not_ready` (error; until TIMPD), `reference_type_mismatch` (the object
pointed at becomes another type than the field takes; error), and `reference_cycle` from
`loadOrder`.

A plan currency that is not the workspace's must be shown to the person before the import. The rules
write one (`currency: { fixed: 'EUR' }`) when the marks of the cells or the header of the column name
it, and nothing else tells of it: there is no item in `open` and no notice.

`plan.propose`, in this order: a profile that matches (TIMPP), else `proposePlan` with the rules,
with `allowNewFields: true`, so that no column disappears unseen; with `useAi`, the feature
`intake.ai` and a setting other than `off`, TIMPA's `proposeWithModel`, which falls back to the
rules by itself. It runs in the request, one model turn a call, with `timeLimitMs` 20,000: the hosted
functions end after 30 seconds (`tools/build/functions.mjs:61`), so a turn of 60 s cannot work there.
It holds no database transaction while it waits. The answer's `stillToAsk` is saved in `plan_to_ask`
with the plan; with `goOn: true` the call takes both from the project, skips the rules, and asks for
the next tables (`goOn` of TIMPA). A call with nothing left to ask changes nothing. No job is needed,
and a person who stops half-way keeps a complete plan. TIMPP and TIMPA are used if they are in `main` when
step TIMPS1S08 starts; if not, their call is one line in `intake/plan.ts` for whoever comes second.

### 5.3 Preview

Before the first phase `settleRun` (5.4) runs for every ended run of the project that still has
ledger rows in state `open` or `handed`; without it a new preview would take records that are there
for new ones. Phases, each in slices of at most 5,000 rows:

1. `keys`: per object `source_key` (C12) and, for each reference by column, `intake_keys`. The
   first slice clears the outcomes of an earlier preview. Then duplicates are marked.
2. `check`: objects by `loadOrder` level. For 1,000 rows at a time: the links of their keys, the
   linked records with `store.getMany` (200 ids a call), then per row `prepareRow`, `readRow` and
   `dryCheck`. The outcome, in this order: `skip` when the plan or a check refuses the row;
   `create` without a link; then C11.
3. `sum`: counts per object, codes, and for at most 10 money fields the sums per currency of the
   source values.

**What has no home** is shown, never passed over. `noHome` is made from the staged objects and the
plan: `objects`: each table with rows that no plan object takes, or whose type is new, with its
rows; `columns`: each column with at least one filled cell that no plan field reads, or that only
fills a new field, with its table and the number of filled cells; `options`: each column with
values that need a new option, how many different ones and in how many rows (the values themselves
are in the plan). The reason stands with each: `not_in_plan` or `needs_new`. A column
read as `sourceId` or by a reference, a currency or a `join` counts as used. A CRM lead without a
place for its company, status or source, or a source's products, is therefore in the preview
before anything is loaded, and again in the report. A load keeps its list in `counts` (names and
numbers only).

The last commit stores the counts and sets `preview_run_id` if the plan and staging are still those
of the start; else the run fails with `outdated`. `preview.get` builds examples when asked, from
the staged rows and the person's present rights; no value is stored with a run.

### 5.4 Load

`load.start` refuses, in this order: `run_active`; `preview_outdated` (`previewRunId` is not the
project's `preview_run_id`); `imports_off`; the plan's errors against the person's rights now
(`VALIDATION`); `configuration_needed` (C14); `confirm_updates` when an object with updates is not
named in `confirm.updates`; `QUOTA_EXCEEDED`. Then it writes the run with its copy of the plan and
queues the job.

**One turn of `intake.load`.** Started by its own topic, or by the end of a batch: then the run is
the one with that `batch_import_id`, and none (somebody's ordinary import) ends the turn. The
topic never says how the import ended: T06C emits `.done` and `.fail` also for one that was
cancelled meanwhile (`status: 'unchanged'`). The turn reads `status` and `errors` of
`tenant.imports`, and goes on only when it is neither `queued` nor `running`. One turn is one batch
and is not cut into slices; it must stay under the runner's 20 seconds.

A turn makes two commits, each of which locks the run and checks that `batch_import_id` is still
what the turn read. Step 1 is the first, with `commitChange(ctx.db, …)`; it **leaves
`batch_import_id` as it is**. Steps 2 to 4 are the second, one `ctx.commit`, which replaces or
clears it. They cannot be one: step 3 reads which rows of the level before were written, and that
stands in the tables only after step 1. A turn cut off between the two is run again, finds nothing
`handed` and goes on with step 2.

1. **Settles** the batch. For each `handed` ledger row of the import: `writtenBy` (C3) knows its
   command id: `written`, with `action` and `version` from there; the row's `result`; the link
   inserted or updated with version, hash and owner. In `errors` with a row of 2 or higher (that
   number minus 2 is the `line`): `refused`, the row `skipped` with the first code, all codes in
   `issues`. Otherwise: the ledger row goes back to `open` (C9); the next batch of that object takes
   open ledger rows first, **with the command id they have**. C9's test, whether the batch settled
   anything at all, belongs to this commit.
2. **Stops** when asked to (`cancel_requested`, or the import was cancelled): `cancelled`. When the
   import ended `failed`: the run `failed` with the import's code (`no_access`, `forbidden`,
   `not_found`, `expired`, `restored`, `rows_missing`; any other code: `import_failed`).
3. **Prepares** the next batch: the next open rows of the first object of the lowest level that has
   any, up to 1,000 with the same columns left out (C10). `checkPlan` and `mayImport` run again
   with the person's rights of now; a field that is not writable any more fails the run with
   `plan_refused`. `prepareRow` runs again, because references of the level before are settled only
   now. Rows it skips are settled at once.
4. **Hands over**: import (`mode: 'upsert'`, `created_by` the owner), chunks, ledger rows, the
   event; `batch_import_id` set.

**One end for every run.** A load may end without a last turn: `internal` on its last attempt,
`stalled`, `restored`. Rows it wrote would then have no link: the next preview would create them a
second time and undo would never find them. So `settleRun(db, runId)` of `intake/settle.ts` does
step 1 for all `open` and `handed` ledger rows of a run whose import is over, in slices, and then
sets those not written to `refused` (reason `not_reached`). It is called by every turn that ends a
run, by the first phase of a preview, by `intake.undo` before anything else, and by the daily sweep. It asks
nothing of the person's rights: it records what happened. It works at any time later, because
history is never swept. Rows without an import (runs of kind `people` and `files`) are settled the
same way once their run is no longer active. The link's `record_version` moves only when the version
written is the next one after it, so a change made here meanwhile still shows. What staging no longer holds (hash, owner) stays null in the link.

With nothing left at pass 1, pass 2 writes the references of an object to itself
(`loadOrder().later`) as updates of `id` and that column. Then phase `verify` reads the written
records back with `getMany` as the person, in slices, for the sum of each money field
(`totals.written`), and the last commit ends the run and sends the notice.

If a turn commits without a batch (all rows were skipped), it queues its own topic again in the
same commit. The daily sweep finds a run that stands still: any `queued` or `running` run without
progress for an hour gets its event again, a load only when its import has ended or is gone. An
import that T06C's own sweep ends after 7 days (`expired`) tells nobody, so this is the only way
such a load goes on. After 8 days without progress a run fails with `stalled`. While the account is
not open the sweep sends no event and does not count those 8 days, since the runs wait on purpose;
but a run of a project untouched for 30 days ends all the same (`stalled`, a paused one
`cancelled`), so that its rows and files go on time. A run whose event was dropped is asked at the
first sweep after the opening, at most a day later.

**`prepareRow(ctx, object, row, pass)`** gives `{ cells, leftOut, issues, skip? }`:

- `applyPlan` of `@erp/intake`. `skip` (an `onError: 'skip_row'`) ends the row with its first code.
- *Reference* `{ object, key }`: `by: 'sourceId'` finds the row of that object by `source_key`,
  else the link of an earlier run; by a column finds `intake_keys`. One hit whose record exists or
  is to be created: its `record_id`. None: `reference_not_found`; two: `ambiguous_reference`; a row
  that was skipped or failed: `reference_not_imported`; a linked record that `getMany` does not
  give: `reference_gone`. Then the field's `onError` decides. The store does not check that a
  target exists (records.md §2.2), so this is the only check.
- *Person by e-mail*: a map from `listTenantMembers(tenantId)`, read once a slice, keyed by
  `normalizeEmailKey`; no member: `unknown_person`. By source id: `unknown_person` until TIMPC.
- *Option*: the option id if the field still has it, else `unknown_option`; `newOption`:
  `needs_option`.
- Then the cells T06C reads: numbers in plain decimals; `true`/`false`; money as two columns
  (`<key>` in minor units, `<key>_currency`); several choices joined by `|`; text through
  `neutralise`, which `readRow` undoes with `restore`, so a value such as `=1+1` or `+46…` is stored
  exactly as in the source. One value cannot survive that pair: a text that itself begins with a
  quote and then a formula sign loses the quote.

### 5.5 Report

`report.get` answers from the run's counts. For each object, `rows = created + updated + unchanged
+ skipped`; the acceptance proves it (KIMP1). `report.skipped` is a CSV of the original columns and
a last column `erp_import_problem` with the codes, every cell through `neutralise`, the file through
`csvLine` of `procedures/csv.ts`. It works while staging still belongs to that run: after a newer
preview or the sweep it is `CONFLICT` `rows_gone`.

### 5.6 Undo

`undo.start` refuses: `run_active`; a run that is not a load that ended (`done`, `failed` or
`cancelled`) with a ledger row in state `written`, `open` or `handed` (else `nothing_to_undo`; the
job settles the last two first); one already undone (`already_undone`); one
with a newer load of the project that is not undone (`newer_run`); one whose ledger is gone
(`too_old`). It runs as the project's owner with their rights at that moment. The commit that makes
the run also clears the project's `preview_run_id`: an undo that stops half-way has already removed
records, so a load needs a new preview from then on. A refused start leaves it as it was.

`intake.undo` goes through the ledger rows in state `written` by `seq` downwards, 200 at a time.
An undo run starts with the phase `ids`: of the rows that already have an `undo_command_id` (an
earlier undo run failed), `writtenBy` says which were carried out, and these are only recorded; every
other row gets a new one. An old id is never sent again by a new run: after a restore the command
log, which is not rewound, would take it for a delete already done, and nothing would be deleted.
Then per row, by its `action` (a turn that was cut off first asks `writtenBy` for its 200 rows):

| Ledger row | What undo does | Kept with the reason |
| --- | --- | --- |
| `create` | `isPointedAt` false and the record at the link's `record_version`: `store.remove(typeId, id, { expectedVersion, commandId })`; the link is deleted | `changed` (another version, or `ConflictError`), `in_use` (something points at it, or `ReferencedError`), `forbidden`, `gone` |
| `update` of a record this run also created (pass 2) | the reference is cleared again with `store.update`, only at the link's version. If the record is then kept, it stays without this one reference, counted as `reference_cleared` | as above |
| `update` of a record that was there before | the history entry of `version` (`store.history`) gives the old values; `store.update` with them and `expectedVersion: version`. The store merges when later saves touched other fields and refuses when they touched the same, or when there are more than 50 of them (§6.9), so the entry is on the first page of 100. No entry: the import changed nothing there, or nothing the person may see now; nothing is written. Computed and numbered fields are left out of the patch | `changed`, `rights_changed` (a field of the run's plan the person can no longer write), `cannot_restore` (`ValidationError`, for example a choice that no longer exists), `forbidden`, `gone` |

After a write the link gets the new version, and `content_hash` null so that a later import writes
again; when the store merged other people's changes, the link keeps its old version, so a further
undo sees the record as changed. Then one commit sets `undone` or `kept` and the counts. A run cut
off in between repeats the same command ids, which write nothing twice. An undo that failed or was
cancelled can be started again and takes the rows still in state `written`.

`isPointedAt(db, schema, typeId, recordId)` is new in `@erp/records` (`store/links.ts`, exported):
whether a live record other than itself points at it, for any delete rule. It is `blockedBy`
without its test for `onDelete: 'block'`; it answers yes or no and names nothing.

At the end: the undone run gets `undone_by_run_id`, the project's `preview_run_id` stays cleared, the
notice goes out. Undo removes what one run created and restores what it updated; numbers drawn from
a numbered field are not given back. Its writes are marked, so they are as quiet as the import.

### 5.7 Sweep

Per workspace, in slices: staging (`rows`, `keys`, `objects`, `source_info`), sources and their files of projects
untouched for 30 days or `removing` (bytes first marked `deleted_at`, then removed from the store);
rows of `stale` objects and rows of no project; uploads never completed after 24 hours; ledger rows of runs finished more
than 30 days ago **and never sooner**, since a waiting `record.*` event still needs them; the links
and runs of `removing` projects, then the project once its ledger is empty; paused runs of untouched
projects cancelled; ended runs with rows not settled (`settleRun`); stuck runs (5.4).

## 6. Isolation, sign-in and permissions

What changes: nine tenant tables; a way to write many records by jobs as one person; a read of the
mark in `workflows.trigger`. Sign-in, roles, grants and the store's rules do not change.

**K1, the isolation suite.** `tenant table intake_projects`, `intake_runs`, `intake_sources`,
`intake_objects`, `intake_rows`, `intake_keys`, `intake_links`, `intake_writes`; every procedure of
4.3 with B's project, run, source and object in place of A's (`NOT_FOUND`); every job of 4.5 with
B's and C's ids in A's event (nothing found, nothing written). `packages/server/test/isolation/
world.ts` gets a project with one staged row, a link, a ledger row and a run per workspace.

**Attack cases** (file `packages/server/test/isolation/intake.test.ts`, each its own test):

1. Another member of the same workspace, an administrator too, reads, cancels, previews, loads,
   undoes a project that is not theirs: `NOT_FOUND`, and no answer differs from an unknown id.
2. A forged event `records.import.done` naming an import of another project or workspace moves no
   run.
3. A plan that names a hidden field answers exactly as for an unknown one; a read-only field is
   refused; neither shows in `targets`.
4. A role loses the field, or the right to create, between two batches: the run fails, the next
   batch is never handed over, the rows before stay as they are.
5. The person leaves the workspace during a load: `no_access`, no further row.
6. A connected id: a `sourceId` cell that is the UUID of a record of this or another workspace
   never becomes that record's id; only the intake chooses record ids.
7. A link to a record the person may not read any more: skipped as `record_gone`; the answer does
   not tell deleted from unreadable. The same for a reference.
8. A person sends `records.create` or `records.update` with a command id of their own, or one a
   ledger row holds: used, handed over, refused, or used and gone from the command log after 14
   days: no quiet record comes of it, and the import's row is not taken for written.
9. A record a person edits after the import: that edit's event starts workflows; only the import's
   version is quiet.
10. A source file's id used in `files.pending`, `files.info`, `files.download`, or as the value of
    an attachment field: not found, `unknown_file`.
11. An infected file, one with a wrong hash, one of an open upload: no byte is read into staging.
12. Undo by a person who lost the right to delete: every record is kept as `forbidden`; undo never
    deletes a record that a record outside the run points at, whatever its delete rule.
13. `undo.kept` and `preview.get` give no record or field the person cannot read now.
14. A skipped-rows file holds no cell that a spreadsheet would run.
15. The two bodies of an e-mail that is a member's and one that is not differ only in
    `unknown_person`; no name, id or address of a member is answered. (Whether an address the
    person already holds is a member's stays visible; every member can see the members' names in
    the people picker, so this is accepted.)

16. A person previews a draft configuration or previews as other roles and calls any `intake.*`
    procedure that changes something: `FORBIDDEN`, no run starts.
17. Two members import the same type at the same time: neither's `batch_import_id`, ledger, counts
    or errors hold a row of the other's.
18. After a restore to a moment inside a load, and inside an undo: a new preview creates nothing
    that is there, and a new undo deletes what the first one had deleted before the restore.

**K2, the permission matrix.** `packages/permissions/test/matrix/part-40.test.ts` with its oracle:
for roles with every mix of create, update and delete on a type, field hidden, field read-only, and
"own records only": the outcome of a preview row, a loaded row and an undone row equals what
`records.create`, `records.update` and `records.remove` give that role.

**What the independent reviewer examines** (an agent that did not see the work,
`docs/REQUIREMENTS.md` section 12):

- TIMPS1: that all nine tables are protected and keyed; that `ownProject` is asked in every
  procedure before anything else is read; that no job takes a tenant or a person from its payload;
  the new file kind (cases 10, 11); that the staging tables and `progress` reach
  no answer but the owner's (`tables.get`, `preview.get`) and no log; the mark: who can write a ledger row, whether an ordinary
  record can be made quiet, whether an imported one can leak a run.
- TIMPS: whose rights a batch is written with and when they are read; that the insert into
  `tenant.imports` gives nothing `importStart` would refuse, but for the row count, which has its
  own limit; ids chosen by the source (case 6); that settling, which reads without a person's
  rights, answers nobody; cases 4, 5, 7, 16, 17.
- TIMPS2: that undo has only the person's rights, deletes nothing it did not create, and that
  `isPointedAt` tells nobody more than yes or no; what a restore does to a half-done undo (case 18).

**Other rules.** Runs, counts, audit entries, events and error reports hold ids, numbers and codes,
never a cell. `ErrorBoundary` texts and job failures are already withheld by the runner.

## 7. Screens for later

Lines for `autobuild/UI_DEFERRED.md`, each written by the track in brackets:

| Screen | What it must do | Procedures |
| --- | --- | --- |
| Imports list [TIMPS1] | own projects with state and last run; start a new one | `projects.list`, `.create` |
| Files [TIMPS1] | drop several files; progress; per file what was read, notices, refusals in plain words | `files.*`, `collect.start`, `runs.get` |
| Mapping [TIMPS1] | per table: which record type; per column: examples, the proposed field, how sure, change it; what is still open; what the workspace lacks | `tables.get`, `plan.*` |
| What the AI may see [TIMPS1] | the four choices of 4.4 for administrators | `settings.module.*` |
| Preview [TIMPS] | counts per type, twenty examples as they will look, problems by kind with their rows, the quota, "this may still refuse some rows" | `preview.*` |
| Confirm [TIMPS] | one button in an empty workspace; per type a tick for updates; a tick for "leave out what the workspace has no place for"; the switch "let these records start workflows" | `load.start`, `projects.update` |
| Progress and report [TIMPS] | rows done; at the end source against created, updated, unchanged, skipped; sums; download of the skipped rows; "correct and send again" | `runs.get`, `report.*` |
| Undo [TIMPS2] | what will go; afterwards what was kept and why, each opening its record | `undo.*` |

## 8. Frozen clauses, people using the app, stand-ins

**Frozen contract clauses changed: none.** C5 is chosen so. If a builder finds one needed, the step
stops and reports.

**What people notice.** Nothing until staff switch `intake.core` on. Then nothing for people who do
not import. While an import runs, the workspace's other bulk jobs (exports, other imports) wait
their turn between batches, and lists show the new records through the change feed as today.

**Stand-ins.** The object store and the scanner have theirs (`FILES_SCAN`). In the hosted app a
file needs the bucket and the scanner of T03; without a bucket `files.start` answers
`files_not_configured`.

**Lines for `docs/HUMAN_TODO.md`**: tell a customer whose roles see "own records only" that the
importer owns every imported record (C13); switch `intake.core` (with `records.csv`) on for tenant number
one and import a real file of the company, then undo it; the privacy text (part design 11): source
rows are kept at most 30 days after the last activity, and what `ai.sends` sends.

**Deploy**: four additive migrations, no new variable, no start-up check.

## 9. Tests and measurements

Suites: `packages/server/test/intake/` (Node project of vitest: `packages/server` is there
already), `packages/server/test/isolation/intake.test.ts`, `isolation-jobs/intake.ts`,
`packages/permissions/test/matrix/part-40.test.ts`, `packages/server-admin/test/restore/
intake.test.ts`, `packages/records/test/links-pointed.test.ts`.

| KPI | Target | Command | Track |
| --- | --- | --- | --- |
| KIMP1b every row ends | 100 % of the rows of TIMPR's fixture files end as created, updated, unchanged or skipped with a reason; the sums agree | `pnpm test packages/server/test/intake/report.test.ts` | TIMPS |
| KIMP3 rights | every case of section 6 refused; K1 and K2 whole | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | all |
| KIMP4 exactly once | a load of 5,000 rows stopped at 100 seeded points (between a row and its progress, between a batch and its settling, before and after the hand-over) and gone on with: 0 duplicates, 0 rows lost | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/load-once.slow.test.ts` (without the variable `vitest.config.ts` finds no test in a `*.slow.test.ts` file) | TIMPS |
| KIMP5 speed | 100,000 records with references within 60 minutes; the preview of them within 10 | `pnpm kpi:intake --gate` (new, `tools/kpi/intake.mjs`) | TIMPS |
| KIMP6 undo | counts per type and all values of the records there before equal those before the run | `pnpm test packages/server/test/intake/undo.test.ts` | TIMPS2, once more over a real load in TIMPS |
| KIMP7 effort | from file to finished preview at most 3 decisions: pick the file, accept the reading, start | `whole-path.test.ts` counts the calls that need a person | TIMPS |
| KIMP17 silence | 1,000 imported and undone records with a matching workflow: 0 runs; with `setsOff: ['workflows']`: 1,000; 1,000 records made by hand meanwhile: 1,000 | `pnpm test packages/server/test/intake/mark.test.ts` | TIMPS1 (written through the store), TIMPS (through a load) |
| K3, K6 | not worse than at the start | `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` | all |

## 10. What other tracks may rely on

- **TIMPC**: `needs` of `plan.get`; `checkPlan`; it replaces `newType`, `newField` and `newOption`
  of the plan by ids with `savePlan(db, actor, …)` of `intake/store.ts`; `source_owner` of a link.
- **TIMPF**: `files` of a bundle stay in the store as long as staging; the ledger row of a record
  gives its id.
- **TIMPV1** needs nothing of these tracks and adds only the folder `intake/sources/`.
- **TIMPVW**: `source_kind = 'connector'`, `connection_id`, `source_config`; one entry in the
  registry of 5.1; `progress` and the state `paused`; `intake_source_info`; and, of
  `intake/stage.ts`, `stagePage(tx, { projectId, runId, objectKey, table, readIds, changedAt })`,
  which writes inside the caller's transaction, so that rows and cursor are saved together (with
  `commitChange(ctx.db, …)`; `ctx.commit` would close the event after the first page). It
  locks the project, upserts by `read_id` (new rows get the next `row_no`) and answers
  `too_many_rows` at `intake.rows` and `too_many_bytes` at `intake.staged_bytes`. A row whose id
  comes again replaces the old one. `beginObject(db, …)` empties an object before a full read and
  before a run of kind `changes`, 20,000 rows a commit (a transaction may last 5 seconds,
  `packages/db/src/tenant-db.ts`), and says whether it is done or to be called again: staging then holds only what changed, and references to the rest
  resolve through the links (5.4). `endObject(tx, …)` sets profiles, count and `ready`. The object
  key is the source's object key, with the plan's `sourceId` set to the id's column by the profile;
  `source_key` follows `read_id` in any case.
  Users of the old system, pipelines, fields and the list of files go to `intake_source_info`, by
  page; ids the vendor reports as deleted too, as kind `deleted`. The vendor account stands in
  `source_config.account`; TIMPVW compares it at every slice.
  TIMPVW can start from TIMPS1 for everything but its whole-path test, which needs TIMPS.
- **TIMPCP**: run kind `people`; ledger pass 3 with `state` and `command_id` as every other row, so
  that its writes are quiet and settled too; one added call where a row is settled as `written`
  (`intake/settle.ts`), in the same commit and so also reached through `settleRun`. **TIMPF**: run
  kind `files`; ledger pass 4. Its fetched files are the kind `intake_file`, not `intake_source`:
  the first becomes an attachment, the second never does. Runs of both kinds are not undone
  (`nothing_to_undo`); only a load is.
- **TIMPU**: its files are intake files (C15). It adds entries to `SOURCE_TYPES`; the files collector
  calls its reader after the scan, in slices of `intake.collect`. `addSource(db, actor, { projectId,
  name, bytes })` of `intake/uploads.ts` adds a file the server holds (an e-mail's attachment,
  `documents.addText`) with the checks of `files.start`, the `storage.bytes` quota and the 20 sources
  among them. Reading by the model is a run of kind `extract` with the job `intake.extract`; the
  one-active-run rule holds. Rows go through `stagePage` with `readIds` null and one more argument,
  `places`. The caller names the object key: the rule that a table takes the key of one it resembles
  (section 3) belongs to the reader `tables` alone, else ten photos of cards would leave one.
  `SourceBundle.kind` gains `'document'` in TIMPU2; staging does not store it. The state of a reading,
  the lines of the document and the estimate stand in TIMPU's own table `tenant.intake_documents`
  (`4050`), because they hold text; `intake_rows.places` is in `4002` and leaves `4050`.
- **TIMPD2, TIMPD** (`docs/design/part-40-changes.md`): `match.by = 'field'` becomes valid by removing
  one check; the preview finds the record and `hand-over.ts` passes its id. `match_field_id` of
  `tenant.imports` stays null, and T09F is not needed. Runs of kind `changes` have several jobs, so for
  that kind the sweep and `runs.cancel` ask `topicOf(run)`, which TIMPD adds with the column
  `intake_runs.stage` (`4041`).
- **TIMPL**: `ownProject` is the one place that says whose project it is.
- **T09E**: `isQuiet(db, w, 'webhooks')` at the start of `webhooks.fanout`. **TINT**: `isQuiet(db,
  w, 'integrations')` at the start of `integrations.plan`, and `linkOf(db, typeId, recordId)` of
  `intake/store.ts` for a record's id at the source.
- **T12I** (erasing one person): staged rows and source files hold that person's data for up to 30
  days; its erasure should mark the workspace's staging `stale`. `markStagingStale(tx)` of
  `intake/store.ts` does it.

Assumed: `@erp/intake` and `@erp/intake-files` exactly as part design section 14.

## 11. Corrections

To `docs/design/part-40.md`; the chain session applies them there:

1. **M5, section 13.1: `tenant.import_done` does not exist.** T06C was built without it
   (`docs/DECISIONS.md`, "T06C plan review round 1"): each row once is the work of
   `tenant.command_log`. `docs/design/part-06.md` still describes the marker table.
2. **M8: the mark is not a member of the audit entry and the event, and it is not set in T06C's
   job.** C5. No frozen clause changes and T06C's file gets no line. Section 13.3's row "T06C's
   import job file: added lines only (M8)" falls away for TIMPS (T09F still changes that file).
3. **M8: imported rows set off workflows, not "notices".** No notice about a record exists outside
   workflow steps today. "AI replies" listen to inbox messages, not to records.
4. **M7, section 4: duplicates in the source** are settled by the fixed rule of C12, since
   `IntakePlan` has no rule for them.
5. **M10: "ownership is set when they join"** needs a way to set `owner_id`, which the record store
   does not have. TIMPCO adds one (settings design, 6a). Until then C13.
6. **M12: undo.** There is no restore of a deleted record and no revert in the store (§6.10); undo
   is built from `remove`, `update` and `history`. It also needs what M6's link does not hold: the
   version written, and whether the write created or updated. That is the ledger.
7. **M14: "cells that begin like a formula are stored as text (`neutralise`)".** They are stored
   as they are; `neutralise` protects a CSV on its way out, and `restore` undoes it on the way in.
8. **Section 6, M6 and section 7**: nine tables, not four; staging is 30 days after the last
   activity (C20).
9. **Section 7: "staging: transient"** needs the replay hook of section 3, because a restore leaves
   transient tables as they are.
10. **Section 8**: `files.add` is two calls (the browser puts the bytes straight into the store);
    `changes.run` and `cutover` are TIMPD's; `intake.files` is TIMPF's.
11. **Section 12, point 4**: by default the AI sees at most 5 values a column, as TIMPA's spec says;
    20 whole rows only when an administrator allows it.
12. **Section 14.2**: a file is at most 25 MB on the server (C16).
13. **Section 5**: TIMPS becomes three tracks (C1), 12, 7 and 13 steps (32, not 18). TIMPS1
    needs TIMPK and TIMPR; TIMPS2 needs TIMPS1; TIMPS needs TIMPS1, and TIMPS2 before its step S11.
    TIMPL is unchanged; TIMPV1 needs none of them; TIMPVW needs TIMPS1 and TIMPP, and TIMPS for its
    step S06; the needs of TIMPC, TIMPF and the tracks cut from them are in the settings design.

To the specs of TINT and T09E, one requirement each, by the chain session (no `TIMP` track edits
them): if TIMPS1 is in `main` first, `integrations.plan` and `webhooks.fanout` call `isQuiet` before
they write a row, with a test (C6). TINT's documents write the topics as `records.created`; its
code subscribes to `record.*` rightly.

To `docs/HOWTO.md`, "Add a tenant table", by TIMPS1: `transient` is no longer the restore's own
rows only.
