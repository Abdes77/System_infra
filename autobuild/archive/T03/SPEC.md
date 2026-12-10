# Spec of track T03: records, second pass

Part 3 of `docs/plan/BUILD_ORDER.md`, work groups F1 (history, relations, unique fields,
repeat-safe saves, automatic numbers, merging of concurrent saves) and F2 (file attachments) of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-03.md`; where this spec names a table,
a file or a procedure without its full shape, the shape is in the design section named.
Step ids are `T03S01` and so on. Migrations and online steps use the numbers `0300` to `0399`.

## Where the track starts

The MVP is built and merged, and so are track T00 (the frozen-contract guard,
`pnpm contract:record`, `pnpm kpi:k<n> --gate`, `pnpm accept:run --only ... --strict`) and
track T02A (the job worker of S2). What is true in the code before this track:

- `packages/records/src/store/write.ts`: `create`, `update` and `remove` are one `commitChange`
  each. `update` and `remove` refuse every save whose `expectedVersion` is not the stored
  version (`ConflictError` with `current`). A write leaves an audit row with the old and new
  value of each changed field (`docs/contracts/records.md` §6.12) and one event. Nothing else
  is kept: there is no history table, no link table, no unique check, no numbering, and a
  request sent twice is applied twice.
- Fourteen field types (`FIELD_TYPES` in `packages/records/src/contract.ts`). A `reference`
  holds one record id; the target is not checked when it is set and nothing happens to the id
  when the target is deleted.
- `storeFile` and `readFile` (`packages/server/src/adapters/files.ts`) keep PNG, JPEG and WebP
  files of at most 512 kB in `tenant.files.bytes`; only logos use them
  (`GET /api/files/:id`). There is no object storage account and no scanning service.
- The form block sends only the fields the person changed, with the version it loaded
  (`packages/blocks/src/blocks/form/model.ts`, `changedPatch`), and on a conflict shows a
  message with a reload.
- Readings: K1 0 leaks in 343 cases, K2 737 of 737, K3 about 570 ms against 300 ms (its repair
  is checklist item 1.3, track T01), K6 shell 265.98 kB against 350 kB.

If `ProcedureMeta` (`packages/api-contract/src/meta.ts`) has the member `effect` when the track
starts (track T01 adds it), every new procedure sets it as design section 4.4 says. If
`maintainIndex` (`packages/records/src/store/index-entries.ts`, track T01) exists, every write
of this track calls it where it calls `syncSearchIndex`.

Before planning, read the job interface that T02A merged (how a job is queued inside the
transaction of `commitChange`, how a handler is registered for a job name and for an event
topic, what runs daily per tenant). Section 10 of the design says what was assumed and what to
do if event topics have no handlers.

## Requirements

Data and contract

- **Q3.1 Seven new tenant tables in six migrations.** `tenant.record_versions`, `record_links`,
  `record_unique_fields` and `record_unique_keys`, `record_counters`, `command_log`,
  `file_objects`, in the migration files `0300_record_versions.sql` to `0305_file_objects.sql`
  under `packages/db/migrations/tenant/`, with exactly the columns, keys, indexes, checks and
  grants of design section 3.1. Every primary key starts with `tenant_id`; every table is
  protected with `tenant_fn.protect` in its migration; none has a foreign key. The app roles
  can only `SELECT` and `INSERT` on `record_versions` and cannot `DELETE` on `file_objects`.
  No migration touches `tenant.records`, `tenant.rt_*` or `tenant.files`. Each table has a row
  factory in `packages/db/test/tenant-rows.ts` and its grants in
  `packages/db/test/client-role.extras.json`. `pnpm db:migrate` and `pnpm check` pass.
- **Q3.2 Two field types.** `multiReference` (an array of record ids of the field's
  `targetTypeId`, at most 100) and `attachment` (an array of file ids, at most 20): kind
  `jsonb`, class `multiChoice`, operators `hasAny` and `hasAll`, not sortable, groupable or
  totalable; stored lower-case, without duplicates, in the given order; an empty array is no
  value. `hasAny` and `hasAll` accept a left field of either type, in the browser and in SQL.
  `sampleSchema()` keeps fourteen fields.
- **Q3.3 Three field options.** `unique?: boolean`, `onDelete?: 'clear' | 'block' | 'cascade'`,
  `autoNumber?: { prefix?, digits? }` on `FieldDef`, in the `field` body of the configuration
  format (no new format version) and in `toSchemaView`. `schemaIssues` reports `invalid_setting` for the
  cases of design section 4.1. Every existing fixture under `packages/config/fixtures/` and
  every template still parses and resolves to the same result.

Record store (F1)

- **Q3.4 History is written.** Every `create`, `update` and `remove`, and every system write
  of Q3.9 and Q3.11, adds exactly one row to `tenant.record_versions` in the same transaction,
  with the version, the action, the changes in the form of records.md §6.12 and the actor. The
  audit row and the event stay as they are.
- **Q3.5 History is read through the reader's rules.** `store.history(typeId, id, { cursor?, limit? })`
  and the procedure `records.history` (feature `records.history`) return the entries newest
  first, 25 by default, at most 100. A record the caller may not read now gives
  `NotFoundError` (`NOT_FOUND`). No entry holds a field that is hidden from the caller or no
  longer in the type; an update entry with no visible change is absent.
- **Q3.6 Concurrent saves merge.** An `update` with an older `expectedVersion` succeeds when
  none of the fields it changes was changed in the versions written since, judged from the
  history rows (design D5); the result holds both people's changes and the version rises by 1.
  When a field clashes, the save is refused with `ConflictError` carrying `current` and
  `fields` (the clashing field ids). When the history rows of the versions in between are not
  complete, or more than 50 versions lie in between, it is refused as today. An
  `expectedVersion` ahead of the stored one and a stale `remove` are refused as today. The
  permission rules on the stored row and on the new row run on the merged row. The frozen
  tests `store-write.test.ts` and `enforce-write.test.ts` pass unedited.
- **Q3.7 A save sent twice is applied once.** `create`, `update` and `remove` take an optional
  `commandId` (UUID; API input `commandId` on `records.create`, `records.update`,
  `records.remove`). The same `commandId` again, from the same user for the same action and
  object, writes nothing and returns the record as the caller may read it now (the id for
  `remove`). A `commandId` used before by another user, action or object is refused with
  `ValidationError` path `commandId`, code `key_reused`. A refused write leaves no claim. Two
  equal requests at the same moment give one write. Rows of `tenant.command_log` older than 14
  days are deleted daily. The helpers are `claimCommand`, `completeCommand` and `sweepCommands`
  in `packages/db/src/command-log.ts`; `commitChange` is not changed.
- **Q3.8 Links are kept.** For every `reference` and `multiReference` value the store keeps
  one row per pointed-at id in `tenant.record_links`, in the save's transaction; the rows of a
  deleted record are removed with it. No read returns rows from this table. The target of a
  reference is still not checked when it is set.
- **Q3.9 Delete rules.** With `onDelete: 'block'` on a field, `remove` of a record that a live
  record points at through that field is refused with `ReferencedError` (API `CONFLICT`,
  `reason: 'referenced'`), after the version check. Otherwise the delete succeeds and a job
  (`records.links.apply`, started by the event `record.deleted`) works through the pointing
  records in pages of 200, one `commitChange` per page: `clear` (the default) removes the id
  from the pointing field, `cascade` deletes the pointing record, and a record that `cascade`
  would delete but that is itself protected by `block` gets its field cleared instead. These
  writes need no permission of the person who deleted the target; each has a history row whose
  `cause` names the deleted record, an audit row and an event. Running the job twice changes
  nothing more. A cycle of `cascade` fields ends.
- **Q3.10 Unique fields.** For a field with `unique` the state in
  `tenant.record_unique_fields` is `building` after the configuration is published, then
  `active` when the job `records.unique.build` found no duplicate among the existing records,
  or `failed` with the number of duplicates and up to 20 of their record ids. While `building`
  and `active`, a save whose value another record holds is refused with `ValidationError`,
  path the field id, code `not_unique`; the error names no record and no value. 50 parallel
  creates of one value give one record. Text, e-mail, phone and URL compare without case. An
  empty value is never a duplicate. Deleting a record frees its values. `records.uniqueStatus`
  and `records.uniqueRecheck` (feature `builder`, grant `customize`) show the state and start
  the check again. Removing `unique` from the field ends enforcement and deletes its keys.
- **Q3.11 Automatic numbers.** A `text` field with `autoNumber` gets `prefix` plus the next
  number, padded to `digits` (default 5), on `create`; a value sent for it is dropped on
  create and on update. 50 parallel creates give 50 different numbers. After the option is
  published, the job `records.number.fill` numbers the existing records that have no value,
  oldest first. Gap-free numbering is not promised.
- **Q3.12 Existing data.** Online step `0300_record_versions` fills the history from
  `tenant.audit_log` (as migrator; one history row per audited record write). Online step
  `0301_record_links` writes the link rows of existing `reference` values, reading records
  through the record store. Each step, stopped after its first page and started again, ends
  with the same rows as an uninterrupted run; a second run changes nothing; saves made while a
  step runs are not disturbed. `pnpm kpi:k4 --gate` passes.

Files (F2)

- **Q3.13 Object storage behind an adapter.** `objectStore()` in
  `packages/server/src/adapters/object-store.ts` with the interface of design section 4.5.
  Callers pass a tenant id and a file id, never a key; the key is `t/<tenant id>/<file id>`.
  S3 when `FILES_S3_BUCKET` is set; otherwise a local folder with HMAC-signed upload and
  download routes; `null` in production without a bucket, and then `files.uploadStart` answers
  `CONFLICT` with `reason: 'files_not_configured'`. The stand-in routes cannot be mounted in
  production. `packages/server/test/live/files.live.test.ts` exists and is skipped without the
  bucket variables.
- **Q3.14 Scanning behind an adapter.** `scanFile` in `packages/server/src/adapters/scan.ts`:
  the stand-in calls a file infected exactly when it holds the EICAR test string; with
  `FILES_SCAN=guardduty` the verdict comes from the object's GuardDuty tag.
- **Q3.15 Upload.** `files.uploadStart`, `files.uploadComplete` and `files.pending` (feature
  `files.attachments`) with the rules of design section 4.4: at most 25 MB; the allowed types;
  the link is signed for this file's size, type and SHA-256 and lasts 10 minutes; completing
  checks the stored size and the first bytes against the type; only the uploader can complete
  or see a file that is not attached.
- **Q3.16 Scan.** Completing queues the job `files.scan` in the same transaction. The job
  sets `clean` or `infected` (with event `files.scanned`), calls the scanner outside any
  transaction, and is retried while the verdict is pending. The bytes of an infected file are
  removed at once. No link is ever given for a file that is not `clean`.
- **Q3.17 Attaching.** The value of an `attachment` field is the list of its file ids. On
  save, every newly added id must be an attachment file of this tenant, uploaded by the saving
  user, not attached anywhere, not deleted, in status `scanning` or `clean`; otherwise
  `ValidationError`, path the field id, code `unknown_file`, whatever the reason. The save
  claims the file for this record and field in its transaction. An id that leaves the value,
  and every file of a deleted record, is marked detached.
- **Q3.18 Reading files goes through the record.** `files.info` and `files.download` take
  record, field and file; they read the record through the record store and answer
  `NOT_FOUND` unless the field value the caller may see holds the file id. A download link
  lasts 60 seconds, exists only for status `clean`, shows inline only PNG, JPEG, GIF, WebP and
  PDF when asked, forces a download with `application/octet-stream` for every other type, and
  carries `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
- **Q3.19 Cleaning up.** Daily per tenant: uploads not completed within 24 hours become
  `failed`; files not attached within 24 hours and files detached for more than 30 days lose
  their bytes (`deleted_at` set, the row stays).
- **Q3.20 Logos.** `storeFile` and `readFile` keep their signatures. Where an object store is
  available a new logo is stored there with a `file_objects` row; otherwise in `tenant.files`
  as today. Every existing logo URL keeps answering. `pnpm files:move-logos` copies old logos
  to the object store and can be run again.
- **Q3.21 Metering, export, deletion.** The daily usage sweep writes the metric
  `storage_bytes` per tenant. The staff export contains the bytes of every stored file. Tenant
  deletion removes every object of the tenant before the purge.

Client

- **Q3.22 Data layer.** The runtime sends one `commandId` per user action and repeats a write
  with the same id, at most twice, only when no HTTP answer came. `BlockDataError` carries
  `fields` and `reason`. `BlockRuntime` gains the optional members `useRecordHistory` and
  `files` (design section 4.9); the frozen `packages/blocks/test/contract/hooks.test.tsx`
  passes unedited.
- **Q3.23 Form.** After a merged save the form shows the merged record. On a conflict with
  `fields` the form marks exactly those fields, shows both values and lets the person keep
  their own or take the other per field, then save again. A delete refused by a `block` rule
  shows a message from the catalog.
- **Q3.24 Widgets.** `multiReference` and `attachment` have an input and a value widget
  (`packages/blocks/src/fields/`), work in the list block's filter editor (`hasAny`), in
  print and in CSV (ids, or file names on export, joined with `;`). A field with `autoNumber`
  is read-only. The attachment widgets are loaded lazily.
- **Q3.25 Blocks.** `recordHistory` (feature `records.history`), `recordRelated` (feature
  `records.relations`) and `fileAttachments` (feature `files.attachments`) with the settings
  of design section 4.9, registered in `packages/blocks/src/standard.ts`, texts from the
  catalog, logical directions, described in `docs/BLOCKS.md`. The three feature keys are in
  `FEATURES` and in no plan.
- **Q3.26 Builder.** The schema editor offers the two types (`attachment` only with the
  feature), the delete rule, "unique values" with its state and "check again", and automatic
  numbering.
- **Q3.27 In the browser.** `e2e/records-merge.spec.ts` (two browsers save one record: other
  fields merge, the same field asks), `e2e/records-history.spec.ts`,
  `e2e/records-relations.spec.ts` (a related list, a blocked delete, a cleared link) and
  `e2e/files-attachments.spec.ts` (upload, scan, open; an EICAR file is blocked) pass in
  `pnpm test:e2e`.

Safety and close

- **Q3.28 Isolation.** `pnpm kpi:k1 --gate`: 0 leaks, with a case for each of the seven new tables
  and each of the eight new procedures (`packages/server/test/isolation-inputs/records-part-03.ts`
  and `files.ts`), and the eleven attack cases of design section 5 in
  `packages/server/test/isolation/part-03.test.ts`.
- **Q3.29 Permissions.** `packages/permissions/test/matrix/part-03.test.ts` holds at least 120
  cases over the operations of design section 5, on both storage settings. `tools/kpi/k2.mjs`
  measures the frozen matrix and every `packages/permissions/test/matrix/*.test.ts`.
  `pnpm kpi:k2 --gate`: 100 %.
- **Q3.30 Independent review.** Every step that changes tenant isolation or permissions is
  reviewed by an agent that did not see the work, with the checklist of design section 5.
- **Q3.31 Frozen contracts.** Exactly the clauses of design section 6 change. Each changed
  frozen file has a `- CONTRACT` line in `docs/DECISIONS.md` written by the step that changes
  it, and `pnpm accept:run --only frozen:reviewed --strict` passes.
- **Q3.32 Speed and size.** `pnpm kpi:k3` is not worse than `main`'s reading;
  `pnpm kpi:k6 --gate` passes with a shell no larger than `main`'s plus 5 kB.
- **Q3.33 Documents.** `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`,
  `docs/BLOCKS.md` and `docs/BUILD_REPORT.md` describe what is built, in sections of this
  track; `docs/HUMAN_TODO.md` has the lines of design section 8, each marked "(from T03)".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; the seven tables and eight procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % of the frozen cases and of at least 120 new ones | `pnpm kpi:k2 --gate` |
| K4 upgrade rehearsal | 0 failed, with online steps `0300` and `0301` | `pnpm kpi:k4 --gate` |
| K3 list speed | not worse than `main` | `pnpm kpi:k3` |
| K6 navigation and shell size | pass; shell at most `main` + 5 kB | `pnpm kpi:k6 --gate` |
| K5, K7 | not worse than `main` | `pnpm kpi:k5`, `pnpm kpi:k7`, only if a step touched what they measure |
| KL lost changes | 0 in 200 generated pairs of concurrent saves | `pnpm test packages/records/test/merge` |
| KR repeated saves | each write sent 3 times gives 1 version step | `pnpm test packages/records/test/commands` |
| KU duplicates in a unique field | 0 after 50 parallel creates | `pnpm test packages/records/test/unique` |
| KF files served without a `clean` scan or without the record check | 0 | `pnpm test packages/server/test/files` |
| KB backfill | stopped and resumed equals one run | `pnpm test packages/server/test/online` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

- A second save of the same record is merged when it touches other fields, where today it is
  refused. When both changed the same field, the person chooses per field.
- A link to a deleted record becomes empty shortly after the delete; before, it kept an id
  that showed nothing.
- Nothing else until someone acts: the three feature keys start off, and unique fields,
  automatic numbers, links to several records and delete rules exist only where a builder
  sets them. A field marked unique is enforced only once the check found no duplicate.
- No existing table is changed, old browser tabs keep working, and no refresh is forced.

## Frozen clauses changed

Under standing consent D11, each with a record line and an independent review. The table with
the wording is design section 6.

- `docs/contracts/records.md`: §2 heading, §2.1, §2.2, §3.1, §3.2, §4.3, §6.8, §6.9, §6.10,
  §6.11; new §1.8, §6.13, §6.14.
- `packages/records/test/contract/field-types.test.ts`: two rows in `TYPES`.
- `docs/contracts/permissions.md`: §3.4, §4.3, §4.4; new §3.8, §5.3.
- `docs/contracts/configuration.md`: §2.3, §3.6, §4.2.
- `docs/contracts/tenancy.md`: §1.4.

No other frozen file changes. A step that finds another frozen test failing stops and reports.

## Out of scope

- Formulas, lookups, number patterns per year or entity, gap-free numbers (F4, L1, L2).
- Encrypting or erasing personal values in history (F12); partitions and archiving of history
  (S5); partitions of the link and unique-key tables.
- A change to `tenant.records`, `tenant.rt_*`, `tenant.files`, `commitChange` or the list of
  files that may import `systemPolicy`.
- Checking that a reference's target exists; restoring deleted records; a second read path
  for related records through the link table.
- Previews made on the server, a storage quota, e-mail to the uploader of an infected file.
- A real bucket, a real scanner, the download domain in front of the bucket: owner steps
  (`docs/HUMAN_TODO.md`). No account is created and nothing is deployed.
- Work of other tracks found broken: it is reported, not repaired.

## Decisions taken by default

Reasons are in design section 2 (D1 to D18).

- One track for F1 and F2: they change the same files.
- History is its own append-only table; the audit log keeps its copy of the changes.
- History is shown by the reader's rules of today, not of the time of the change.
- Merging is judged from history rows; without complete rows the save is refused as before.
- Repeat-safe saves are done in the record store with two helpers of `@erp/db`; the log holds
  identifiers only.
- The record's value stays the source; the link table is a copy used only on delete.
- Many-to-many is the field type `multiReference`, not an option of `reference`.
- Delete rules: default `clear`; `block` inside the delete; `clear` and `cascade` by a job.
- Unique values are stored as SHA-256 hashes; the publish is never refused, the mark takes
  effect after the check.
- Automatic numbers are a field option with a counter row per field, not a system column.
- Files get a new table; quarantine is a status; a file belongs to one field of one record.
- Constants: 25 MB per file, 20 files per field, 100 ids per `multiReference`, upload link 10
  minutes, download link 60 seconds, unattached files kept 24 hours, detached files 30 days,
  command log 14 days, merge across at most 50 versions.
- S3 through `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` (Apache-2.0).
- Logos are not scanned; they are validated by their first bytes as today.
- Download links point at the bucket's own host until the owner decides on a CDN.
- New field options and types are optional members of the field body; no new configuration
  format version (track T04 brings format 2, which shares that body).
- New permission-matrix cases live in `packages/permissions/test/matrix/`.

## Step outline

Steps run in this order. Kinds: build, test, integrate. "Fable" in the review column is the
independent review of a change to isolation or permissions (`fable` at `high`); "opus" is a
standard review (`opus` at `high`). No step is built by Fable. Every step with a Fable review
lies within the first sixteen steps, so they come as early as their dependencies allow. A step that changes
a frozen file also runs `pnpm contract:record` and writes its record lines; `records.md` is
changed by several steps, and each writes a new line for it (the check reads the last one).

Milestone 1, foundations

| Step | Title | Kind | Produces | Model, effort | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T03S01 | The seven tables | build | Migrations `0300` to `0305`, Drizzle descriptions, row factories, grant extras, tenancy.md §1.4. Proven by `pnpm db:migrate`, `pnpm check`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | sonnet, high | Fable | Q3.1, Q3.31 |
| T03S02 | Field types and options in the contract and the configuration format | build | `contract.ts`, `model/values.ts`, `model/schema.ts`, `expr/check.ts`, `packages/config/src/format/schema.ts`, `toSchemaView`; records.md §2, §3.1, §3.2, §4.3; configuration.md §2.3, §3.6, §4.2; `field-types.test.ts`. Proven by `pnpm test packages/records packages/config`, `pnpm check` | opus, high | opus | Q3.2, Q3.3, Q3.31 |

Milestone 2, the record store

| Step | Title | Kind | Produces | Model, effort | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T03S03 | History: written on every save, read through the reader's rules | build | `store/history.ts`, calls in `write.ts`, `RecordStore.history`, procedure `records.history`, feature key `records.history`; records.md §6.13, §1.8; permissions.md §3.4, §3.8. Proven by `pnpm test packages/records/test/history` | opus, high | Fable | Q3.4, Q3.5, Q3.30, Q3.31 |
| T03S04 | Merging of concurrent saves | build | `store/merge.ts`, `update` in `write.ts`, `ConflictError.fields`, `conflictDataSchema.fields`; records.md §6.9, §6.11; permissions.md §4.3, §4.4. Proven by `pnpm test packages/records/test/merge packages/records/test/contract packages/permissions/test/contract` | opus, high | Fable | Q3.6, Q3.30, Q3.31 |
| T03S05 | Repeat-safe saves | build | `packages/db/src/command-log.ts`, `store/commands.ts`, `commandId` in the three inputs and the API, the daily sweep; records.md §6.14. Proven by `pnpm test packages/records/test/commands` | opus, high | Fable | Q3.7, Q3.30, Q3.31 |
| T03S06 | Links kept by the store, and the `block` rule | build | `store/links.ts` (`syncLinks`, `removeLinks`, `blockedBy`), `ReferencedError`, its mapping to `CONFLICT`; records.md §6.10. Proven by `pnpm test packages/records/test/links` | opus, high | opus | Q3.8, Q3.9, Q3.31 |
| T03S07 | Delete rules by job: `clear` and `cascade` | build | `applyDeleteRules` and its system writes, `packages/server/src/record-jobs.ts` with the handlers for `record.deleted` and `records.links.apply`. Proven by `pnpm test packages/records/test/links packages/server/test/record-jobs` | opus, high | Fable | Q3.9, Q3.30 |
| T03S08 | Unique fields | build | `store/unique.ts`, `reconcileFieldSettings`, handler for `config.published`, job `records.unique.build`, procedures `records.uniqueStatus` and `records.uniqueRecheck`; records.md §6.8. Proven by `pnpm test packages/records/test/unique packages/server/test/record-jobs` | opus, high | Fable | Q3.10, Q3.30, Q3.31 |
| T03S09 | Automatic numbers | build | `store/numbering.ts`, job `records.number.fill`; records.md §6.8 (numbers). Proven by `pnpm test packages/records/test/numbering` | sonnet, high | opus | Q3.11, Q3.31 |
| T03S10 | Online steps for history and links | build | `packages/db/online/0300_record_versions.ts`, `0301_record_links.ts`, `tools/records/backfill-versions.ts`, `backfill-links.ts`, their tests. Proven by `pnpm test packages/server/test/online`, `pnpm db:online --target test`, `pnpm kpi:k4 --gate` | opus, high | Fable | Q3.12, Q3.30 |
| T03S11 | Isolation and permission suites for the record store | integrate | `isolation-inputs/records-part-03.ts`, `isolation/part-03.test.ts` (cases 1 to 3, 5, 7, 8, 10), `packages/permissions/test/matrix/part-03.test.ts` (history, merge, replay, unique, delete rules), `tools/kpi/k2.mjs`. Reads the combined diff of T03S03 to T03S10. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | Fable | Q3.28, Q3.29 |

Milestone 3, files on the server

| Step | Title | Kind | Produces | Model, effort | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T03S12 | Object store and scan adapters with their stand-ins | build | `adapters/object-store.ts`, `adapters/scan.ts`, `routes/files-local.ts`, the two S3 packages, `test/live/files.live.test.ts`. Proven by `pnpm test packages/server/test/files`, `pnpm check` (licences) | opus, high | Fable | Q3.13, Q3.14, Q3.30 |
| T03S13 | Upload, scan and clean-up | build | `procedures/files.ts` (`uploadStart`, `uploadComplete`, `pending`), `files/detect.ts`, `file-jobs.ts` (`files.scan`, the daily sweep), feature key `files.attachments`. Proven by `pnpm test packages/server/test/files` | opus, high | Fable | Q3.15, Q3.16, Q3.19, Q3.30 |
| T03S14 | Attachments in the record store; info and download through the record | build | `store/attachments.ts`, calls in `write.ts`, `files.info`, `files.download`; records.md §6.8 (`unknown_file`), permissions.md §5.3. Proven by `pnpm test packages/records/test/attachments packages/server/test/files` | opus, high | Fable | Q3.17, Q3.18, Q3.30, Q3.31 |
| T03S15 | Logos, metering, staff export and tenant deletion | build | `adapters/files.ts`, `tools/files/move-logos.ts` with the script `files:move-logos`, `usage-sweep.ts`, `packages/server-admin/src/procedures/export.ts` and `delete.ts`. Proven by `pnpm test packages/server/test/adapters packages/server/test/files packages/server/test/usage-sweep packages/server-admin` | sonnet, high | opus | Q3.20, Q3.21 |
| T03S16 | Isolation and permission suites for files | integrate | `isolation-inputs/files.ts`, cases 2, 4, 6, 9, 11 in `isolation/part-03.test.ts`, the file cases of the matrix. Reads the combined diff of T03S12 to T03S15. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | Fable | Q3.28, Q3.29 |

Milestone 4, the client

| Step | Title | Kind | Produces | Model, effort | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T03S17 | Data layer and hooks | build | `packages/blocks/src/hooks.ts`, `packages/runtime/src/data/` (`commandId`, retry, `fields` and `reason`, history and file queries, upload). Proven by `pnpm test packages/blocks packages/runtime` | sonnet, high | opus | Q3.22 |
| T03S18 | Form: merged saves and per-field conflicts | build | `packages/blocks/src/blocks/form/`, catalog texts. Proven by `pnpm test packages/blocks/test/form` | opus, high | opus | Q3.23 |
| T03S19 | `multiReference` widgets, filter editor, print, CSV, numbered fields | build | `packages/blocks/src/fields/`, `blocks/list/FilterEditor.tsx`, `packages/server/src/procedures/csv.ts`. Proven by `pnpm test packages/blocks packages/server/test/csv` | sonnet, high | opus | Q3.24 |
| T03S20 | Attachment widgets and the block `fileAttachments` | build | `packages/blocks/src/fields/` (lazy), `blocks/fileAttachments/`, `standard.ts`, `docs/BLOCKS.md`. Proven by `pnpm test packages/blocks`, `pnpm kpi:k6 --gate` | opus, high | opus | Q3.24, Q3.25 |
| T03S21 | Blocks `recordHistory` and `recordRelated` | build | `blocks/recordHistory/`, `blocks/recordRelated/`, feature key `records.relations`, `standard.ts`, catalog texts, `docs/BLOCKS.md`. Proven by `pnpm test packages/blocks`, `pnpm check` | sonnet, high | opus | Q3.25 |
| T03S22 | Builder: types, delete rule, unique, numbering | build | `packages/builder/src/schema-editor/FieldForm.tsx`, `model.ts`. Proven by `pnpm test packages/builder` | sonnet, high | opus | Q3.26 |
| T03S23 | In the browser: merge, history, relations | integrate | `e2e/records-merge.spec.ts`, `records-history.spec.ts`, `records-relations.spec.ts`, and repairs of what they find. Proven by `pnpm test:e2e` | opus, high | none | Q3.27 |
| T03S24 | In the browser: attachments | integrate | `e2e/files-attachments.spec.ts`, and repairs of what it finds. Proven by `pnpm test:e2e` | opus, high | none | Q3.27 |

Milestone 5, close

| Step | Title | Kind | Produces | Model, effort | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T03S25 | Speed and size against `main` | test | Readings of K3, K4 and K6 after the whole track, and the repair if one is worse. Proven by `pnpm kpi:k3`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate` | opus, high | opus | Q3.32 |
| T03S26 | Acceptance run | test | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and of design section 9, ending with `pnpm accept:run --only verify,test:e2e,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict` | sonnet, medium | none | all |
| T03S27 | Document refresh | build | The documents of Q3.33 and the `docs/HUMAN_TODO.md` lines. Proven by `pnpm check` | sonnet, medium | opus | Q3.33 |
