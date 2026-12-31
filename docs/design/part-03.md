# Design of part 03: records, second pass

Track T03, work groups F1 and F2 of `docs/plan/ROADMAP.md`. Requirements: `autobuild/archive/T03/SPEC.md`
(Q3.1 to Q3.33). Steps are `T03S01` and so on. Migration and online-step numbers: `0300` to `0399`.

## 1. What this part delivers

Every record gets a history: who changed which field, when, from what to what. Two people can
save the same record without losing work: saves that touch different fields are merged, and a
save that is sent twice is applied once. A field can hold links to several records, a builder
decides what happens to links when the target is deleted, a field can be marked unique, and a
text field can number records automatically. Files can be attached to records: they go to
object storage through a short-lived upload link, are scanned for malware, and are downloaded
only through a check on the record they belong to. Stored bytes are metered per tenant.

Out of this part: formulas, lookups and number patterns per year or entity (F4, L1, L2);
gap-free numbering (L2); encrypting or erasing personal values in history (F12); history
partitions by month and archiving (S5); previews and thumbnails made on the server; a quota on
storage; notifications by e-mail (the uploader of an infected file is told in the app); a
restore of deleted records; putting the bought download domain in front of the bucket
(section 8).

## 2. Design decisions

Each entry: the fork, the choice, the reason, the option rejected.

**D1. One track, not two.** F1 and F2 change the same files: `packages/records/src/contract.ts`,
`packages/records/src/store/write.ts`, `packages/records/src/model/values.ts`,
`packages/config/src/format/schema.ts`, `packages/config/src/features.ts`,
`packages/blocks/src/fields/FieldInput.tsx` and `FieldValue.tsx`,
`packages/builder/src/schema-editor/FieldForm.tsx`, `packages/db/test/tenant-rows.ts`,
`packages/db/test/client-role.extras.json`, the frozen `docs/contracts/records.md` and
`configuration.md`, and the frozen `packages/records/test/contract/field-types.test.ts`. Two
tracks would rewrite each other. The spec is `autobuild/archive/T03/SPEC.md`. The storage core of
F2 (adapters, upload, scan) depends on no F1 step, so the planner may order it freely.

**D2. No change to `tenant.records`, `tenant.rt_*` or `tenant.files`.** Part 2 (track T02B)
replaces `tenant.records` by a split table at the same time. A column added here could be lost
or could make a part-3 migration depend on part 2. So everything new lives in side tables, and
the store reaches the record tables only through `tableOf(type)` and `rowColumns(type)`
(`packages/records/src/store/get.ts`), as today. Rejected: the system column `number` of
`docs/plan/DATA_MODEL.md` section 6 (see D9) and a nullable `bytes` on `tenant.files` (see D12).

**D3. History is its own table, written in the save's transaction; the audit log stays as it
is.** Decision 007 names `record_version`, append-only. The table is `tenant.record_versions`
(plural like `config_versions`). One row per version of a record: create, every update (also
one that changes nothing), delete. The row is written inside the same `commitChange` as the
record. `audit_log.detail.changes` is still written (records.md §6.12 unchanged): the staff
audit screen and the tenant export read it, and DATA_MODEL says both are written until F1
decides. Decision: both stay; part 11 (S5) may stop the copy in the audit log when it archives.
Rejected: reading history from `audit_log`. The client role cannot read that table
(tenancy.md §5.3), and opening it would expose every other audited action.

**D4. History is read through the reader's rules of today.** `store.history` first reads the
record as `get` does. A record the reader may not read now has no history for them
(`NotFoundError`). Each entry is cut down to the fields the reader may see now (the same filter
`readAccessOrNull(...).values` applies to a row); fields that no longer exist in the type are
dropped; an update entry with nothing left is left out, so a reader does not even learn that a
hidden field changed. Rejected: evaluating the read rule against each old version. No rule
engine for past rows exists, and "whoever may read the record may read how it came to be" is
what people expect. The reviewer is asked to examine this choice (section 5).

**D5. Merging uses the history rows.** Decision 013: a save says which fields it changes;
different fields merge, the same field is refused with both values. Today `update` refuses any
save whose `expectedVersion` is not the stored version. New rule, with stored version `cur` and
`expectedVersion` `exp`:

- `exp == cur`: as today.
- `exp > cur`: `ConflictError`, as today.
- `exp < cur`: the store reads the history rows of versions `exp+1` to `cur` (the row is locked,
  so the set is stable). `touched` is the union of the field ids in their `changes`. `mine` is
  the set of fields of the validated patch (after locked fields were dropped) whose new value
  differs from the stored value. If `mine` and `touched` share no field, the patch is applied to
  the stored row and the version becomes `cur + 1`. Otherwise `ConflictError` with `current`
  (as today) and a new member `fields`: the clashing field ids.
- Safe fallback: if not exactly `cur - exp` history rows are found, or `cur - exp > 50`, the
  save is refused with `ConflictError` as today. So a record written without history (test
  helpers, the perf seed) never merges wrongly.

`remove` with an old version stays refused: deleting what someone just changed must be a
decision. Permission checks do not move: the rule on the stored row and the rule on the new row
(permissions.md §4.3) run on the merged row. `fields` can only name fields the caller sent, so
it never names a hidden field. Rejected: comparing whole rows sent by the client (the client
would have to send values it may not see) and a per-field version counter (a column per field
or a second table read on every save).

The frozen tests need no edit: every stale save in
`packages/records/test/contract/store-write.test.ts` and
`packages/permissions/test/contract/enforce-write.test.ts` either changes the same field on
both sides, is ahead of the stored version, or is a `remove`. Only the wording of the clauses
changes (section 6).

**D6. A save that is sent twice is applied once, through `tenant.command_log`.** Decision 013:
every write is a command with an id made by the client; the log is kept 14 days.
`records.create`, `records.update` and `records.remove` take an optional `commandId` (a UUID).
The store claims the id at the start of `authorize` with `insert ... on conflict do nothing`.
If the row is new, the write goes on and the same transaction commits both. If the id was
already there, the store stops the write and answers by reading the record again through
`get` (create, update) or with the stored id (remove). The log holds identifiers only (action,
object id, user), never record values, so the copy rule of `CLAUDE.md` is not touched. An id
used before by another user, for another action or another record is refused
(`ValidationError`, path `commandId`, code `key_reused`) and returns nothing. A refused write
rolls its claim back, so it can be sent again. `commitChange` and tenancy.md §5.1 are not
changed: the claim is two helpers in `@erp/db` called by the store. Rejected: a claim inside
`commitChange` for every write (changes a frozen clause and every caller for no gain now; F5,
F13 and V1 can call the same helpers).

**D7. Links live in `tenant.record_links`, kept by the store; the value stays in the record.**
Decision 007 names `record_link` with a delete rule (block, clear, cascade). The record's own
value stays the source: `reference` keeps its id in `data`, lists and filters work as today.
The link table is a copy kept in the save's transaction, used for one thing: finding who
points at a record when it is deleted. No read path returns rows from it. Rejected: a second
read path for "related records" through the link table. It would be a second place where
permissions must hold, and the list filter (`eq` on a reference field) already gives the
list; its speed is the job of `tenant.record_index` (checklist item 1.3, track T01).

**D8. Many-to-many is a new field type `multiReference`.** It relates to `reference` as
`multiChoice` relates to `choice`: the value is an array of record ids of one target type.
`reference` itself does not change, so nothing built on it moves. Filters use `hasAny` and
`hasAll`. Rejected: an option `many` on `reference` (one type with two value shapes breaks
every reader of the type) and a link record type between the two sides (possible today, but
then every many-to-many needs a hand-built type, list and form).

**D9. What happens on delete is a field option, applied after the delete by a job.** Option
`onDelete` on `reference` and `multiReference`: `clear` (default), `block`, `cascade`.

- `block` is checked inside the delete: if a live record points at the record through a field
  with `block`, `remove` is refused with the new `ReferencedError`.
- `clear` and `cascade` run after the delete, in pages, in a job started by the event
  `record.deleted`. `clear` removes the id from the pointing field; `cascade` deletes the
  pointing record. Each page is one `commitChange`. These are system writes: they do not ask
  whether the person who deleted the target may edit the pointing records, because the rule
  was set by whoever built the type. Each such write gets a history row whose `cause` names the
  deleted record.
- A record that `cascade` would delete but that is itself protected by `block` is not deleted;
  its pointing field is cleared instead, so no dead link stays.

Reason for the job: a company can have 50,000 contacts; one transaction for all of them would
hold locks for minutes. Reason for `clear` as the default: today a deleted target leaves an id
that shows nothing; after this part the field is truly empty, which looks the same and makes
the filter `empty` right. Existence of the target is still not checked when a reference is
set: the frozen test of records.md §6.8 stores a reference to an id that has no record, and
CSV import relies on it. Rejected: refusing unknown targets on save.

**D10. Unique is enforced by a real constraint, and takes effect once a check found no
duplicate.** Decision 007: `record_unique_key (tenant_id, field_id, value)` with a unique
constraint, freed on delete. Table `tenant.record_unique_keys`; the value is stored as a
SHA-256 hash of its canonical form, so the table holds no second copy of personal values and
long text fits a key. The option `unique` on a field is a wish; `tenant.record_unique_fields`
holds the state per field: `building`, `active` or `failed`. After a configuration with a
newly unique field is published, a job writes the keys of the existing records. No duplicate:
`active`. Duplicates: `failed`, with their count and up to 20 record ids; the keys are removed
and nothing is enforced until the builder presses "check again". While `building` and
`active`, every save writes and checks keys. This is how "a field can be marked unique only
once its duplicates are gone" (`docs/plan/BUILD_ORDER.md`) is met without a publish that
scans two million records. Empty values hold no key. Text, e-mail, phone and URL compare
without case. Rejected: refusing the publish (a count over all records inside the publish
request, and still a race with saves running at that moment).

**D11. Automatic numbers are a field option with a counter row.** DATA_MODEL planned a system
column `number`; D2 rules that out. Option `autoNumber: { prefix?, digits? }` on a `text`
field: on create the store takes the next value from `tenant.record_counters` in the same
transaction and stores `prefix` plus the zero-padded number as the field's value. Users cannot
set or change the value (it is dropped like a locked field). Existing records get numbers
from a job, oldest first. No promise of gap-free numbers: that is L2. Rejected: a database
sequence per field (a sequence cannot be protected per tenant and is not transactional).

**D12. Files: a new table `tenant.file_objects`; object storage and scanning behind two
adapters.** Decision 021 decides the shape (one bucket per region, a prefix per tenant, a
`file` row per object with size, hash, type and scan status, upload by one-time permission,
download by a one-minute link after a check on the record). `tenant.files` cannot hold these
rows: its `bytes` column is `not null` and limited to 512 kB, and D2 forbids changing it. So
object-stored files get `tenant.file_objects`; `tenant.files` stays for the logos it already
holds. DATA_MODEL's separate `attachment` table is folded into `file_objects`: a file belongs
to at most one field of one record, so the three columns `type_id`, `record_id`, `field_id`
say it all.

**D13. Quarantine is a state, not a place.** Decision 021 says uploads go "into quarantine".
The bucket is private and no download link is ever issued for a file whose status is not
`clean`. So one object key per file is enough, and nothing is moved or copied after the scan.

**D14. The attachment is a field type whose value is the list of file ids.** New field type
`attachment`; the value is an array of ids of `file_objects` rows, stored in the record like
any value. History, merge, permissions (hidden, read-only) and the audit log then work for
attachments without special code. On save the store checks every newly added id (a file of
this tenant, uploaded by the saving user, not yet attached, not `infected` or `failed`) and
claims it in the same transaction. A removed id marks the file detached; its bytes are deleted
30 days later. Download never trusts the file id alone: the caller names record, field and
file, the server reads the record through the store and looks for the id in the field value
the caller may see. Rejected: attachments outside the record value (a second permission
model).

**D15. Logos are small, public and validated by their first bytes; they are not scanned.**
`storeFile` keeps its signature and takes any `kind` it is given (today `logo`; part 4 adds
`app_icon`); what follows holds for every kind stored through it. Where an object store is available, a new logo goes there
with a `file_objects` row of status `clean`; where none is (production without a bucket), it
goes to `tenant.files` as today. `readFile` looks in `file_objects` first, then in
`tenant.files`, so every existing logo URL keeps working. Moving old logos is a command, not
an online step: an online step runs once, and this one must wait for a bucket that does not
exist yet.

**D16. The live link host is the bucket's own host for now.** `docs/REQUIREMENTS.md` section 3
says a separate download domain is bought. A presigned S3 link already points at a host that
is not the app's and carries no app cookie, which is the security purpose of decision 021.
Putting the bought domain in front needs a CDN with its own signing; that is an owner step and
a small change inside the adapter (`signDownload`), listed in section 8. Nothing outside the
adapter depends on the host.

**D17. New field options and types need no new configuration format version.** They are
optional members and two more values of `type`; every existing document stays valid. Track T04
(F9) introduces format 2 at the same time (`docs/design/part-04.md`, 2.2: it only adds
optional members too); a version bump here would collide with it.

**D18. Extra permission-matrix cases live outside the frozen folder.** The frozen matrix
(`packages/permissions/test/contract/matrix.test.ts`, 737 cases) is not edited. New cases go to
`packages/permissions/test/matrix/part-03.test.ts`, and `tools/kpi/k2.mjs` measures the frozen
suite plus every `packages/permissions/test/matrix/*.test.ts`.

## 3. Data

All tables are in schema `tenant`, are created empty, start their primary key with
`tenant_id`, call `select tenant_fn.protect('tenant.<name>')` in the creating migration, and
have no foreign keys (a split records table cannot be referenced, and `purge_tenant` deletes
by `tenant_id`). Side rows that copy record data are keyed by tenant, type and record id.

### 3.1 Migrations (`packages/db/migrations/tenant/`)

**`0300_record_versions.sql`**

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `type_id` | `uuid not null` | |
| `record_id` | `uuid not null` | |
| `version` | `int not null` | the record's version after the write; check `>= 1` |
| `action` | `text not null` | check in `('create','update','delete')` |
| `changes` | `jsonb not null default '{}'` | `{ "<field id>": [old or null, new or null] }`, the form of records.md §6.12; check `jsonb_typeof = 'object'` |
| `base_version` | `int` | set when the save was merged: the `expectedVersion` it came with |
| `cause` | `jsonb` | set for system writes: `{ "kind": "link", "typeId", "recordId" }` or `{ "kind": "number" }` |
| `actor_user_id` | `uuid` | |
| `actor_staff_id` | `uuid` | |
| `command_id` | `uuid` | the `commandId` of the save, if any |
| `at` | `timestamptz not null default now()` | |

Primary key `(tenant_id, type_id, record_id, version)`. Append-only:
`revoke all on tenant.record_versions from erp_client, erp_admin; grant select, insert on tenant.record_versions to erp_client, erp_admin;`
(the pattern of `config_versions` in `0005_config.sql`).

**`0301_record_links.sql`**: `tenant_id`, `from_type_id uuid not null`, `from_record_id uuid not null`,
`field_id uuid not null`, `to_record_id uuid not null`, `created_at timestamptz not null default now()`.
Primary key `(tenant_id, from_record_id, field_id, to_record_id)`. Index
`record_links_to_idx on (tenant_id, to_record_id, field_id)`. Default grants.

**`0302_record_unique.sql`**

- `tenant.record_unique_fields`: `tenant_id`, `field_id uuid not null`, `type_id uuid not null`,
  `state text not null` (check in `('building','active','failed')`),
  `duplicates int not null default 0`, `sample jsonb not null default '[]'` (up to 20 record
  ids that collided), `cursor uuid` (last record id the build job finished),
  `started_at timestamptz not null default now()`, `finished_at timestamptz`. Primary key
  `(tenant_id, field_id)`. Default grants.
- `tenant.record_unique_keys`: `tenant_id`, `field_id uuid not null`, `value_hash text not null`,
  `type_id uuid not null`, `record_id uuid not null`. Primary key
  `(tenant_id, field_id, value_hash)`: this is the constraint that makes a value unique. Index
  `record_unique_keys_record_idx on (tenant_id, record_id)`. Default grants.

**`0303_record_counters.sql`**: `tenant_id`, `field_id uuid not null`, `type_id uuid not null`,
`next_value bigint not null default 1` (check `>= 1`). Primary key `(tenant_id, field_id)`.
Default grants.

**`0304_command_log.sql`**: `tenant_id`, `command_id uuid not null`, `actor_user_id uuid`,
`actor_staff_id uuid`, `action text not null`, `object_kind text not null`,
`object_id text not null`, `result jsonb` (identifiers only, for example
`{ "typeId", "id", "version" }`), `created_at timestamptz not null default now()`. Primary key
`(tenant_id, command_id)`. Index `command_log_created_idx on (tenant_id, created_at)`. Default
grants (the sweep deletes).

**`0305_file_objects.sql`**

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `id` | `uuid not null` | from `newId()`; also the last part of the object key |
| `kind` | `text not null` | `'attachment'` or `'logo'`; later parts add kinds, so no check constraint |
| `name` | `text not null` | the file name as uploaded, cleaned, at most 255 characters |
| `content_type` | `text not null` | the detected type, not the claimed one |
| `size` | `bigint not null` | bytes; check `>= 0` |
| `sha256` | `text` | hex, set when the upload is completed |
| `status` | `text not null` | check in `('uploading','scanning','clean','infected','failed')` |
| `scan_detail` | `text` | what the scanner named, for `infected` |
| `scanned_at` | `timestamptz` | |
| `uploaded_by` | `uuid` | user id |
| `type_id`, `record_id`, `field_id` | `uuid` | set together when a record save claims the file |
| `attached_at`, `detached_at` | `timestamptz` | |
| `created_at` | `timestamptz not null default now()` | |
| `deleted_at` | `timestamptz` | set when the bytes were removed from storage |

Primary key `(tenant_id, id)`. Index `file_objects_record_idx on (tenant_id, record_id) where record_id is not null`.
Index `file_objects_sweep_idx on (tenant_id, status, created_at)`. Rows are never deleted by
the app: `revoke delete on tenant.file_objects from erp_client, erp_admin;`.

For each table: a row factory in `packages/db/test/tenant-rows.ts`, a line in
`packages/db/test/client-role.extras.json` with exactly its grants, and a Drizzle description
under `packages/db/src/schema/` (`docs/HOWTO.md`, "Add a migration"). Numbers `0306` to `0399`
stay free.

### 3.2 Online steps (`packages/db/online/`)

Both follow `0002_search_index.ts`: the step file only calls a function in `tools/records/`,
`forEachTenant` remembers the last finished tenant, work is done in pages, and a row that
already exists is left as it is. So a step can be stopped at any point and started again.

- **`0300_record_versions.ts`** calls `backfillRecordVersions(ctx)` in
  `tools/records/backfill-versions.ts`. Per tenant, with `tenantDbFor(tenantId, 'migrator', ctx.env)`
  (the client role cannot read `audit_log`): pages of 1,000 audit rows with `object_kind = 'record'`
  and `action` in `record.create`, `record.update`, `record.delete`, ordered by `id`. Each
  becomes one history row: `type_id = detail->>'typeId'`, `record_id = object_id`,
  `version = detail->>'version'`, `changes = detail->'changes'`, the actor ids and `at` from the
  audit row, `action` without its prefix. `on conflict do nothing`. The SQL is one function,
  `backfillVersionsFromAudit(tx, { afterAuditId, limit })`, in
  `packages/records/src/store/history.ts`; the step saves the last audit id per tenant with
  `ctx.saveState`.
- **`0301_record_links.ts`** calls `backfillRecordLinks(ctx)` in `tools/records/backfill-links.ts`.
  Per tenant: the published schema as `tools/search/backfill.ts` reads it; for each type with a
  `reference` field, pages of 200 live records through the record store with a policy that
  reads everything and writes nothing (the same local policy as in `tools/search/backfill.ts`,
  not `systemPolicy`); each page is one `commitChange` that inserts the missing link rows with
  `syncLinks`. This cannot be a SQL migration, although the roadmap asks for "the same
  migration": which keys of `data` are references is known only from the configuration, which
  is resolved with template layers of the platform database.

No backfill is needed for unique keys, counters, the command log or `file_objects`: nothing
uses them before this part.

### 3.3 Existing tenants

Nothing is rewritten and nothing is lost. Records, the audit log and `tenant.files` keep every
row. Existing configurations stay valid without change (D17). Until `0301` has run for a
tenant, a deleted target leaves its id in pointing records, exactly as today; `block` cannot
be set on a field before this release, so no rule depends on missing links. Until `0300` has
run, the history panel shows only changes made after the release; merging does not depend on
it (D5 needs only the rows written after the base version was read).

## 4. Server, API and client

### 4.1 Record contract (`packages/records/src/contract.ts`)

Members are added, none renamed or removed.

- `FIELD_TYPE_KEYS` gains `multiReference` and `attachment`. `FIELD_TYPES`:
  `multiReference: info('jsonb', 'multiChoice', ['hasAny', 'hasAll'], '')` and the same for
  `attachment`. Both have class `multiChoice`, so `packages/records/src/expr/check.ts` changes
  one test: `hasAny` and `hasAll` need a left field whose class is `multiChoice` (today: whose
  type is `multiChoice`). `evaluate.ts` and `sql/compile.ts` already work by class.
- `FieldDef` gains `unique?: boolean`, `onDelete?: 'clear' | 'block' | 'cascade'`,
  `autoNumber?: { prefix?: string; digits?: number }`. `targetTypeId` is also required for
  `multiReference`.
- Values (`packages/records/src/model/values.ts`). `multiReference`: an array of strings,
  otherwise `invalid_type`; each a UUID, otherwise `invalid_format`; stored lower-case,
  without duplicates, in the given order; more than 100 entries is `too_long`; an empty array
  gives `null`. `attachment`: the same rules with at most 20 entries. `sampleSchema()` in
  `packages/records/src/testing.ts` keeps its fourteen fields.
- Schema rules (`packages/records/src/model/schema.ts`): `invalid_target` also for a
  `multiReference` without a live target type. New code `invalid_setting`: `unique` on a type
  other than `text`, `number`, `date`, `email`, `phone`, `url`, `reference`; `unique` together
  with `autoNumber`; `autoNumber` on a type other than `text`, with a `prefix` longer than 20
  characters or outside `[A-Za-z0-9 _./-]`, or `digits` outside 1 to 12; `onDelete` on a type
  other than `reference` and `multiReference`.
- `CreateInput`, `UpdateInput` and `RemoveInput` gain `commandId?: string`.
- `ConflictError` gains `fields?: string[]`. New `ReferencedError` (no members besides the
  message).
- `RecordStore` gains
  `history(typeId, id, options?: { cursor?: string; limit?: number }): Promise<HistoryPage>` with
  `HistoryPage = { entries: HistoryEntry[]; nextCursor?: string }` and
  `HistoryEntry = { version: number; at: string; action: 'create' | 'update' | 'delete'; actor: { userId: string | null; staff: boolean; system: boolean }; changes: Record<string, [FieldValue | null, FieldValue | null]>; cause?: { kind: 'link' | 'number'; typeId?: string; recordId?: string } }`.
  Newest first; `limit` 1 to 100, default 25; the cursor is the lowest version already
  returned. `staff` is true when a staff id made the write (the id itself is not given);
  `system` is true when neither a user nor a staff id did.

### 4.2 Record store (`packages/records/src/store/`)

`write.ts` keeps the three writes and calls the new files at fixed points. The new logic sits
in new files, so the merge with tracks T01 and T02B, which also edit `write.ts`, stays small.

| File | Exports | Called |
| --- | --- | --- |
| `history.ts` | `writeVersion(tx, row)`; `history(ctx, typeId, id, options)`; `changedSince(tx, type, id, fromVersion, toVersion)`; `backfillVersionsFromAudit` | `writeVersion` in `apply` of create, update, remove and of the system writes |
| `merge.ts` | `mergePlan(stored, expectedVersion, patch, touched)` returning `apply` or the clashing fields | in `update`, where today a version mismatch throws |
| `commands.ts` | `withCommand(ctx, input, change, replay)` | wraps the `commitChange` of create, update, remove when `commandId` is given |
| `links.ts` | `syncLinks(tx, type, id, changes)`; `removeLinks(tx, id)`; `blockedBy(tx, schema, type, id)`; `applyDeleteRules(ctx, { typeId, recordId, limit })` | sync in create and update; `blockedBy` and `removeLinks` in remove |
| `unique.ts` | `syncUniqueKeys(tx, type, id, changes)`; `freeUniqueKeys(tx, id)`; `reconcileFieldSettings(db, schema)`; `buildUniqueKeys(ctx, { fieldId, limit })` | sync in create and update; free in remove |
| `numbering.ts` | `assignNumbers(tx, type, values)`; `fillNumbers(ctx, { fieldId, limit })` | in create, before validation |
| `attachments.ts` | `claimFiles(tx, type, id, actor, changes)`; `detachFiles(tx, id)` | claim in create and update; detach in remove |

Rules the builder of these files must keep:

- **Order inside `update`.** `authorize` locks the row as today. Then: claim the command (if
  any); validate the patch; if `expectedVersion` is older, `changedSince` and `mergePlan`;
  write the row with the version condition `r.version = <cur>`; `syncLinks`, `syncUniqueKeys`,
  `claimFiles`; `syncSearchIndex` as today; `writeVersion`. Refusals keep the order of
  permissions.md §4.3; `not_unique` and `unknown_file` are `ValidationError`s raised in
  `apply` (the constraint is the judge), after the permission checks.
- **System writes** (`applyDeleteRules`, `fillNumbers`, `buildUniqueKeys`) take
  `{ db, schema, now }` and no policy. Each does one narrow thing (empty one link field, set
  `deleted_at`, set one number, write keys) through its own `Change` and `commitChange`, with
  actor `{ userId: null, staffId: null, requestId: '<job name>:<delivery id>' }`. They write
  history, audit and event rows like a user's write, and keep the search index and, once
  part 1 is merged, the record index (`maintainIndex`) exactly as `update` and `remove` do:
  the system writes call the same after-write helpers, they do not repeat them. They do not import
  `packages/records/src/system.ts`: the list of permissions.md §6 does not grow.
- **Unique keys.** Canonical form before hashing: `text`, `email`, `phone`, `url`: the stored
  value, Unicode NFC, lower-cased; `number`: `String(value)`; `date` and `reference`: the
  stored value. Hash: SHA-256, hex. A save touches keys only for fields with `unique` whose
  state row is `building` or `active` (one query per save of a type that has such fields).
  Insert with `on conflict do nothing returning`; when nothing comes back and the existing key
  belongs to another record: `ValidationError`, path the field id, code `not_unique`. The
  error names no other record.
- **Numbers.** `insert into tenant.record_counters (tenant_id, field_id, type_id, next_value) values (..., 2) on conflict (tenant_id, field_id) do update set next_value = tenant.record_counters.next_value + 1 returning next_value - 1`.
  Value: `(prefix ?? '') + String(n).padStart(digits ?? 5, '0')`. A value sent for such a field
  is dropped on create and on update.
- **Files.** A newly added id must name a `file_objects` row with `kind = 'attachment'`,
  `uploaded_by` the actor's user id, `record_id is null`, `deleted_at is null` and `status` in
  `('scanning','clean')`; anything else is `ValidationError`, path the field id, code
  `unknown_file` (one code for every reason). The claim sets `type_id`, `record_id`,
  `field_id`, `attached_at`. An id that leaves the value, and every file of a deleted record,
  gets `detached_at = now()`.

`reconcileFieldSettings(db, schema)` compares the published schema with
`record_unique_fields` and `record_counters` and returns what to start: for a field that is
newly `unique` it inserts the state row `building` and returns `{ job: 'records.unique.build', fieldId }`;
for a state row whose field is no longer `unique` it deletes the state row and returns the
same job (the job then deletes the keys in pages); for a field that newly has `autoNumber` it
returns `{ job: 'records.number.fill', fieldId }`.

### 4.3 Repeat-safe helper (`packages/db/src/command-log.ts`, exported by `@erp/db`)

- `claimCommand(tx, { commandId, actor, action, object }): Promise<{ replay: false } | { replay: true; result: Json | null }>`:
  the insert described in D6; on an existing row with another user, action, object kind or
  object id it throws `ValidationError([{ path: 'commandId', code: 'key_reused' }])`.
- `completeCommand(tx, commandId, result)`: stores the identifiers.
- `sweepCommands(db, olderThanDays = 14)`: deletes old rows in batches of 5,000.

### 4.4 API (`packages/api-contract/src/contract/`, handlers in `packages/server/src/procedures/`)

Existing procedures:

- `records.create`, `records.update`, `records.remove`: input gains `commandId: z.string().uuid().optional()`.
- `conflictDataSchema` (`packages/api-contract/src/errors.ts`) gains `fields: z.array(z.string()).optional()`.
  `mapped()` in `procedures/records.ts` maps `ReferencedError` to `CONFLICT` with
  `data.reason = 'referenced'`. No new error code.
- `fieldValueSchema` already allows arrays of strings.

New procedures (all `scope: 'tenant'`):

| Procedure | Feature | Input | Output |
| --- | --- | --- | --- |
| `records.history` | `records.history` | `{ typeId, id, cursor?, limit? }` | `HistoryPage` of 4.1; `NOT_FOUND` when the record is not readable |
| `records.uniqueStatus` | `builder`, grant `customize` | `{ typeId }` | `{ fields: { fieldId, state: 'none' \| 'building' \| 'active' \| 'failed', duplicates, sample: string[] }[] }` |
| `records.uniqueRecheck` | `builder`, grant `customize` | `{ fieldId }` | `{ state: 'building' }`; resets the state row, deletes nothing itself, queues `records.unique.build` |
| `files.uploadStart` | `files.attachments` | `{ name, size, contentType, sha256 }` | `{ fileId, upload: { url, method: 'PUT', headers }, expiresAt }` |
| `files.uploadComplete` | `files.attachments` | `{ fileId }` | `{ fileId, status }` |
| `files.pending` | `files.attachments` | `{ fileIds }` (at most 20) | `{ files: FileInfo[] }`: only files the caller uploaded and that are not attached |
| `files.info` | `files.attachments` | `{ typeId, recordId, fieldId }` | `{ files: FileInfo[] }` for the ids in the field value the caller may see |
| `files.download` | `files.attachments` | `{ typeId, recordId, fieldId, fileId, inline? }` | `{ url, expiresAt }` |

Part 1 (track T01) adds `effect` to a procedure's meta, and a procedure without it is refused
while a tenant is in the read-only stage. When the meta has that member at the start of the
track, the new procedures set it: `read` for `records.history`, `records.uniqueStatus`,
`files.pending`, `files.info` and `files.download`; `change` for `records.uniqueRecheck`,
`files.uploadStart` and `files.uploadComplete`.

`FileInfo = { id, name, size, contentType, status, createdAt }`. Handlers of `files.*` are in
the new `packages/server/src/procedures/files.ts`, added to `procedures/index.ts`.

Rules of the file procedures:

- `files.uploadStart`: `size` 1 to 26,214,400 (25 MB, `MAX_ATTACHMENT_BYTES`); the file
  extension and `contentType` must be in `ATTACHMENT_TYPES` (PDF, PNG, JPEG, GIF, WebP, plain
  text, CSV, DOCX, XLSX, PPTX, ODT, ODS, ZIP), otherwise `VALIDATION` `file_type`; at most 50
  files of one user in status `uploading`, otherwise `VALIDATION` `too_many`. One
  `commitChange` (`file.upload.start`) inserts the row with status `uploading`. The upload link
  lasts 10 minutes and is signed for exactly this key, size, type and hash. In production
  without a bucket: `CONFLICT` with `reason: 'files_not_configured'`.
- `files.uploadComplete`: only the uploader, only in status `uploading`; anything else is
  `NOT_FOUND`. Outside any transaction the server asks the store for the object's size and
  reads its first 4,096 bytes; a size that differs or a content that does not match the type
  (`detectType` in `packages/server/src/files/detect.ts`, by the first bytes) sets status
  `failed`, deletes the object and answers `VALIDATION` `file_content`. Otherwise one
  `commitChange` (`file.upload.complete`) sets `content_type`, `sha256`, status `scanning` and
  queues the job `files.scan`.
- `files.info` and `files.download`: `store.get(typeId, recordId)`; no row, or the field value
  the caller sees does not hold `fileId`: `NOT_FOUND`. `files.download` then needs status
  `clean`: `scanning` gives `CONFLICT` `reason: 'file_not_ready'`, `infected` and `failed`
  give `CONFLICT` `reason: 'file_blocked'`. The link lasts 60 seconds. It is `inline` only when
  asked and only for PNG, JPEG, GIF, WebP and PDF; every other type is sent as a download
  (`Content-Disposition: attachment`) with `Content-Type: application/octet-stream`. Every
  response carries `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.

### 4.5 Adapters (`packages/server/src/adapters/`)

- **`object-store.ts`**: `objectStore(): ObjectStore | null`.
  `ObjectStore = { signUpload({ tenantId, fileId, contentType, size, sha256, expiresInS }), stat({ tenantId, fileId }), readRange({ tenantId, fileId, from, to }), read({ tenantId, fileId }), write({ tenantId, fileId, contentType, bytes }), signDownload({ tenantId, fileId, fileName, contentType, inline, expiresInS }), remove({ tenantId, fileId }), removeTenant(tenantId) }`.
  Callers never pass a key: the adapter builds `t/<tenant id>/<file id>` itself. With
  `FILES_S3_BUCKET` set it is S3 (packages `@aws-sdk/client-s3` and
  `@aws-sdk/s3-request-presigner`, Apache-2.0; presigned `PUT` with signed `Content-Length`,
  `Content-Type` and `x-amz-checksum-sha256`; presigned `GET` with response-header overrides).
  Otherwise it is the local stand-in, a folder (`FILES_DIR`, default `.tmp/objects`), except
  when `NODE_ENV` is `production`: then it is `null`.
- **`scan.ts`**: `scanFile({ tenantId, fileId }): Promise<{ verdict: 'clean' | 'infected' | 'pending'; detail?: string }>`.
  With `FILES_SCAN=guardduty` it reads the object tag `GuardDutyMalwareScanStatus`
  (`NO_THREATS_FOUND` is clean, `THREATS_FOUND` infected, no tag yet pending). Otherwise the
  stand-in: it reads the bytes and answers `infected` exactly when they contain the EICAR test
  string.
- **`files.ts`** (`storeFile`, `readFile`): D15.
- **Stand-in routes** `packages/server/src/routes/files-local.ts`, mounted only when the local
  store is active: `PUT /api/files/local/upload/:token` and
  `GET /api/files/local/download/:token`. The token is the link's facts (tenant, file, purpose,
  size, type, hash, expiry) with an HMAC-SHA-256 over them, key `FILES_SIGNING_SECRET` (a
  fixed development value when unset; the route refuses to mount in production). The upload
  route checks size and hash and accepts one upload per file.

### 4.6 Jobs, events and sweeps

Names and payloads are fixed here; how a handler is registered and a job queued is part 2's
interface (section 10). Payloads hold identifiers only; every handler can run twice without
harm.

| Trigger | Handler (file in `packages/server/src/`) | What it does |
| --- | --- | --- |
| event `config.published` | `record-jobs.ts` | `reconcileFieldSettings`, then queues what it returns |
| event `record.deleted` `{ typeId, id, version }` | `record-jobs.ts` | if a `reference` or `multiReference` field of the published schema targets `typeId`: queues `records.links.apply` |
| job `records.links.apply` `{ typeId, recordId }` | `record-jobs.ts` | `applyDeleteRules` with pages of 200 until done; queues itself again when its time budget ends |
| job `records.unique.build` `{ fieldId }` | `record-jobs.ts` | `buildUniqueKeys` with pages of 500 records ordered by id from `cursor`; at the end sets `active`, or `failed` and deletes the field's keys; for a field without a state row it only deletes keys |
| job `records.number.fill` `{ fieldId }` | `record-jobs.ts` | `fillNumbers`: records of the type without a value, ordered by `created_at`, `id`, pages of 200 |
| job `files.scan` `{ fileId }` | `file-jobs.ts` | reads the row in one short transaction; calls `scanFile` outside; `pending` throws so the delivery is retried; otherwise one `commitChange` (`file.scan`) sets `clean` or `infected`, `scanned_at`, `scan_detail`, with event `files.scanned` `{ fileId, status }`; for `infected` the object is removed and `deleted_at` set |
| daily, per tenant | `file-jobs.ts`, `record-jobs.ts` | `sweepCommands`; files `uploading` for more than 24 hours become `failed`; unattached files older than 24 hours and files detached more than 30 days ago lose their bytes (`remove`, `deleted_at`) |

The link, unique and number jobs belong to the bulk queue; `files.scan` to the interactive one.

Metering: `packages/server/src/usage-sweep.ts` adds the metric `storage_bytes` (`set: true`):
the sum of `size` over `file_objects` rows with `deleted_at is null` and status other than
`uploading` and `failed`; a `failed` file kept with its record because it cannot be scanned counts too.

### 4.7 Feature keys (`packages/config/src/features.ts`), all start off

- `records.history`: the history procedure and the block `recordHistory`. History rows are
  written for every tenant, key or not.
- `records.relations`: the block `recordRelated`.
- `files.attachments`: the `files.*` procedures, the block `fileAttachments`, and the upload
  and download controls of an `attachment` field.

Merging, repeat-safe saves, `multiReference`, `onDelete`, `unique` and `autoNumber` are part of
the core record store; they have no key. The last four do nothing until a builder sets them.

### 4.8 Configuration (`packages/config/src/`)

- `format/schema.ts`: `fieldBodySchema` accepts `type` `multiReference` and `attachment`, and
  the optional members `unique: z.boolean()`, `onDelete: z.enum(['clear','block','cascade'])`,
  `autoNumber: z.strictObject({ prefix: z.string().max(20).optional(), digits: z.number().int().min(1).max(12).optional() })`.
  A wrong shape is `invalid_shape` as for every member.
- `toSchemaView` passes the three members on; `stackIssues` reports `invalid_setting` from
  `schemaIssues` at the field, next to `invalid_target`.
- `ResolvedField` carries the members to the client.

### 4.9 Client

- **Hooks** (`packages/blocks/src/hooks.ts`), optional members of `BlockRuntime` in the way of
  `csv` and `useAsk`; the frozen `hooks.test.tsx` is not edited.
  `useRecordHistory?(typeId: string, id: string | null): HistoryState` with
  `HistoryState = { entries: HistoryEntry[]; isLoading: boolean; error: BlockDataError | null; hasMore: boolean; loadMore(): void }`.
  `files?: FileTransfer` with
  `FileTransfer = { upload(file: File, onProgress?: (fraction: number) => void): Promise<FileInfo>; useFiles(typeId, recordId, fieldId, pendingIds?: readonly string[]): { files: FileInfo[]; isLoading: boolean }; open(typeId, recordId, fieldId, fileId, inline?: boolean): Promise<void> }`.
  Exported wrappers: `useRecordHistory`, `useFileTransfer` (null without the feature).
  `BlockDataError` gains `fields?: string[]` and `reason?: string`.
- **Runtime** (`packages/runtime/src/data/`): `RuntimeApi` gains `records.history` and
  `files.*`; `keys.ts` gains `historyKey` and `filesKey` under the type prefix, so a save
  invalidates them; `useRecordChanges` makes one `commandId = newId()` per user action and
  retries that mutation up to two times, with the same id, only when no HTTP answer came;
  `errors.ts` copies `fields` and `reason` from the `CONFLICT` data. `upload` computes the
  SHA-256 with WebCrypto, calls `files.uploadStart`, sends the bytes with `PUT`, calls
  `files.uploadComplete`. `open` calls `files.download` and navigates to the link.
- **Form block** (`packages/blocks/src/blocks/form/`): it already sends only changed fields
  with the version it loaded. A merged save needs nothing new: the returned row replaces the
  form's base. On `CONFLICT` with `fields`, the form marks exactly those fields, shows both
  values, and offers per field "keep mine" or "take theirs"; saving again sends the kept
  fields with `current.version`. On `CONFLICT` with `reason: 'referenced'` a delete shows the
  catalog text for it.
- **Field widgets** (`packages/blocks/src/fields/`): `multiReference` input (a picker over the
  target type's records by label, like the `reference` input, with several values) and value
  (labels through `useLabels`); `attachment` input (upload with progress, remove, status) and
  value (name, size, status, open); a field with `autoNumber` is shown read-only with "set on
  save" while empty; `format.ts`, `printValue.ts` and the list block's `FilterEditor.tsx`
  (`hasAny`) learn the two types. The attachment widgets are loaded lazily, so the shell does
  not grow (K6).
- **CSV** (`packages/server/src/procedures/csv.ts`): `multiReference` is exported and imported
  as ids joined with `;`; `attachment` columns are exported as file names joined with `;` and
  ignored on import.
- **Blocks** (`packages/blocks/src/blocks/`, registered in `standard.ts`, texts in the block
  catalog, described in `docs/BLOCKS.md`):
  - `recordHistory` (feature `records.history`): settings `{ typeId, recordId: operand, pageSize? (5 to 100, default 25) }`.
    A list of entries, newest first: when, who (shown as a `user` field value is shown; "Staff"
    or "System" from the catalog otherwise), and per changed field its name, old and new value
    through `FieldValue`. An entry with `cause.kind = 'link'` says that a linked record was
    deleted.
  - `recordRelated` (feature `records.relations`): settings
    `{ typeId, recordId: operand, relations?: { typeId, fieldId }[], pageSize? (1 to 50, default 5) }`.
    Without `relations` it shows every `reference` and `multiReference` field of the visible
    record types that targets `typeId`. Per relation: a heading (plural name of the pointing
    type and the field's name), the count (`useTotals`), and the first rows (`useRecords` with
    the filter `eq(field, id)` or `hasAny(field, [id])`), each shown by its label, with "show
    more". Event `open` with `{ typeId, id }`. It uses only the existing hooks.
  - `fileAttachments` (feature `files.attachments`): settings `{ typeId, recordId: operand, fieldId, readOnly? }`.
    The files of one attachment field of one record, with upload and remove outside a form;
    each change is one `updateRecord` of that field.
- **Builder** (`packages/builder/src/schema-editor/FieldForm.tsx`, `model.ts`): the two new
  types (`attachment` only with the feature `files.attachments`); for `reference` and
  `multiReference` the choice "when the linked record is deleted"; "unique values" for the
  types that allow it, with the state from `records.uniqueStatus` (being checked, active, or
  the number of duplicates with a link to them and "check again"); "number automatically" with
  prefix and digits for `text`.
- **Staff packages.** `packages/server-admin/src/procedures/export.ts`: the export adds one
  entry `file_objects/<id>` per file whose bytes still exist, read through
  `objectStore().read`. `packages/server-admin/src/procedures/delete.ts`: `deleteTenant` calls
  `objectStore()?.removeTenant(tenantId)` before the purge. Nothing else of this part is
  staff-only.

## 5. Isolation, sign-in and permissions

Sign-in does not change.

**What changes for isolation.** Seven new tenant tables. A new way for bytes to enter and leave
(signed links). Jobs that write records without a user. A table (`command_log`) whose rows
decide what a repeated request gets back.

**What changes for permissions.** History is a new read of field values. A stale save can now
succeed. System writes change records their trigger's user may not edit. A unique refusal
tells that a value exists somewhere in the tenant. `block` tells that something points at a
record. File bytes are reachable through a record.

**Attack cases for K1** (`packages/server/test/isolation/`). The suite derives one case per
tenant table from the row factories and one per procedure from
`packages/server/test/isolation-inputs/*.ts`; add `records-part-03.ts` and `files.ts` there
with the id swaps for every new procedure. In addition `part-03.test.ts`, tenant A's user
against tenant B's data:

1. `records.history` with B's record id: `NOT_FOUND`.
2. A save with a `reference`, `multiReference` or `attachment` value that names B's record or
   file: the reference is stored as an id that resolves to nothing; the attachment is
   `unknown_file`; no row of B changes; the link row carries A's tenant id.
3. A `commandId` that B used: the write runs as new in A and returns nothing of B.
4. `files.uploadComplete`, `files.pending`, `files.info`, `files.download` with B's file or
   record ids: `NOT_FOUND` or an empty list.
5. The same value in a unique field of A and of B: both saves succeed.
6. Stand-in links: a token changed in any part is refused; an upload token does not download;
   a token is refused after its expiry; a second upload for a completed file is refused; a
   token of A never reaches an object under `t/<B>/`.
7. Jobs: a delivery in tenant A whose payload names B's record, field or file finds nothing
   and changes nothing.
8. Delete in B with `cascade` and `clear` rules: no row of A changes.

Inside one tenant, user against user:

9. Attaching a file another user uploaded: `unknown_file`. `files.pending` with another user's
   file ids: empty.
10. Another user's `commandId`: `key_reused`, no data.
11. A file id copied into a second record: `unknown_file`.

**Cases for K2** (`packages/permissions/test/matrix/part-03.test.ts`, at least 120 cases, both
storage settings, built as a matrix of read rule {allowed, by condition true, by condition
false, none} × field mode {visible, hidden, read-only} × operation):

- History: a hidden field appears in no entry, as old or new value; an entry that changed only
  hidden fields is absent; a record that is not readable gives `NotFoundError`; a removed field
  is absent.
- Merge: another user's change of a field hidden from the caller does not block the caller's
  save and is not named in `fields`; `current` of a conflict has no hidden field; a read-only
  field in the patch is dropped before `mine` is computed; the update rule is checked on the
  stored row and on the merged row; a stale `remove` is refused.
- Replay: a replayed update returns the row as the caller may see it now; a caller who lost
  read access gets `NotFoundError`.
- Unique: the refusal carries no record id and no value.
- Delete rules: `block` refuses whether or not the caller may see the pointing record; `clear`
  and `cascade` change pointing records the caller may not edit, with a system actor and a
  `cause`.
- Files: download and info need the record readable and the field visible; hidden field or
  unreadable record: `NOT_FOUND`; read-only field: download works, adding and removing files is
  dropped like any locked field; status not `clean`: no link.

**What the independent reviewer must examine** (an agent that did not see the work, Fable at
`high`; `docs/REQUIREMENTS.md` section 12):

1. `history.ts`: every path that returns `changes` passes through the read access filter of the
   current reader; no entry, count or cursor reveals a hidden change; choice D4.
2. `merge.ts` and `update`: the row lock covers the history read; the fallback to refusal on
   incomplete history; no permission check moved or skipped; `fields` cannot name a hidden or
   read-only field.
3. `commands.ts` and `packages/db/src/command-log.ts`: a replay never returns another user's
   or another tenant's data; a rolled-back write leaves no claim; two equal requests at the
   same moment give one write.
4. `links.ts`: system writes change exactly one thing each, cannot be reached from a procedure
   with a caller's input other than through a real delete, and write history and audit.
5. `unique.ts`, `numbering.ts`: no value leaves through an error; keys are per tenant.
6. `attachments.ts` and `procedures/files.ts`: the only way to a link is a record read through
   the store plus membership of the id in the visible value; the claim rules; one error for
   every refusal reason.
7. `object-store.ts`, `files-local.ts`: keys are built from the tenant id of the request
   context only; what the signature covers; expiry; the headers of decision 021; the stand-in
   cannot be active in production.
8. The grants of the seven tables against section 3, and that `record_versions` cannot be
   updated or deleted by the app roles.
9. Every changed frozen clause of section 6 against the code.

## 6. Frozen contract clauses changed

Standing consent D11 applies: each changed file gets a `- CONTRACT` line at the end of
`docs/DECISIONS.md` (form in `docs/design/part-00.md`), `pnpm contract:record` updates the
manifest, and the step is independently reviewed. No file is added under `docs/contracts/`; new
clauses are appended to existing sections and existing numbers do not move.

| File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- |
| `docs/contracts/records.md` | §2 heading and §2.1 | Sixteen types. Two rows: `multiReference`: array of record ids, operator `->`, `jsonb`, `hasAny hasAll`, not sortable, groupable or totalable; `attachment`: array of file ids, the same. | D8, D14 |
| | §2.2 | The value rules of 4.1 for the two types. | |
| | §3.1 | `FieldDef` also has `unique`, `onDelete`, `autoNumber`; `targetTypeId` for `reference` and `multiReference`. | D9 to D11 |
| | §3.2 | `invalid_target` also for `multiReference`; new code `invalid_setting` with the cases of 4.1. | |
| | §4.3 | "`hasAny` and `hasAll` need a field of class `multiChoice` (`multiChoice`, `multiReference`, `attachment`) as their `left`." | D8 |
| | §6.8 | `create` takes `commandId`; a field with `autoNumber` gets its value from the store and a sent value is dropped; `not_unique` and `unknown_file`. | D6, D10, D11, D14 |
| | §6.9 | Replaces "On a mismatch nothing is written and the store throws `ConflictError`" by the rule of D5. Every successful update still adds exactly 1 to the stored version. | D5 |
| | §6.10 | `remove` takes `commandId`; it is refused with `ReferencedError` when a `block` field points at the record; a stale version is still `ConflictError`; links, unique keys and files of the record are released. | D9 |
| | §6.11 | `ConflictError` carries `current` and, after a refused merge, `fields`. Order of refusals of `remove`: as before, then `ReferencedError` last. | D5, D9 |
| | new §6.13 | `history`: the method of 4.1 and the rules of D4. Every create, update and remove writes one `record_versions` row in its transaction. | D3, D4 |
| | new §6.14 | Repeat-safe writes: the rules of D6. | D6 |
| | new §1.8 | The side tables of section 3 and that the store alone writes them. | |
| `packages/records/test/contract/field-types.test.ts` | table `TYPES` | Two rows: `multiReference: ['jsonb', 'multiChoice', 'hasAny hasAll', '']`, `attachment` the same. | the test compares the key list |
| `docs/contracts/permissions.md` | §3.4 | Hidden fields are also absent from history entries. | D4 |
| | new §3.8 | History is read through the read rule and field modes of the reader at the time of reading. | D4 |
| | §4.3 | The step "version mismatch: `ConflictError`" becomes: an older `expectedVersion` is merged when no field clashes (records.md §6.9), otherwise `ConflictError`; then the rule on the new row is checked on the merged row. For `remove`: `ReferencedError` after the version check. | D5, D9 |
| | §4.4 | A conflict reply may carry `fields`; they are fields the caller sent. | D5 |
| | new §5.3 | File bytes: a link is given only for a file id found in a field value the caller may see, of a record the caller may read. | D14 |
| `docs/contracts/configuration.md` | §2.3 | The `field` body may also have `unique?`, `onDelete?`, `autoNumber?`; `type` may be `multiReference` or `attachment`; `targetTypeId` belongs to `reference` and `multiReference`. | D17 |
| | §3.6 | `toSchemaView` fields also carry `unique?`, `onDelete?`, `autoNumber?`. | |
| | §4.2 | `invalid_setting` joins the codes taken from `schemaIssues`. | |
| `docs/contracts/tenancy.md` | §1.4 | `SELECT, INSERT` only on `config_versions` and `record_versions`; no `DELETE` on `file_objects`. | section 3 |

Not changed: records.md §6.12 (audit detail and event payloads), §7.1 (`sampleSchema`),
tenancy.md §2.3 (`tenant.files`) and §5.1 (`commitChange`), permissions.md §6 (who may import
`systemPolicy`), every other frozen test. If a build step finds that another frozen test
fails, it stops and reports; it does not edit the test.

## 7. What people using the app notice

- **A second save of the same record now succeeds when it touches other fields**
  (`BUILD_ORDER.md`, "What interrupts people using the app"). The form then shows the merged
  record. When both changed the same field, the message names those fields and lets the person
  choose per field, where today the whole save is refused and the person reloads.
- **A link to a deleted record becomes empty** within moments of the delete. Before, the field
  kept an id that showed nothing. The filter "is empty" now finds such records.
- Nothing else changes until someone acts: the three feature keys start off; unique fields,
  automatic numbers, links to several records and delete rules exist only where a builder sets
  them.
- Kept small by: seven new empty tables, so no existing table is locked or rewritten; online
  steps that run in pages beside normal use; browser tabs with the old client keep working
  (`commandId` is optional, extra members of an error are ignored, and the server merges their
  saves too); no forced refresh.
- A builder who marks a field unique sees "being checked" first. If duplicates exist, the
  field is not enforced and the builder sees how many there are.

## 8. Stand-ins and the owner's list

No object storage account and no scanning service exist. The build runs against the local
folder store and the EICAR scanner of 4.5; both sit behind the adapters, so the live services
change no caller. The test `packages/server/test/live/files.live.test.ts` (run by `pnpm test:live files`, as
`stripe.live.test.ts`) uploads, scans and downloads one file against the real bucket. In
production without a bucket, attachments answer `files_not_configured` and logos stay in
`tenant.files`.

Lines for `docs/HUMAN_TODO.md` (added by the track's document step in the sections on accounts
and on launch, each marked "(from T03)"):

- Create the S3 bucket in Frankfurt (`eu-central-1`): private, "block all public access" on,
  versioning on, a lifecycle rule that deletes non-current versions after 30 days, and a CORS
  rule that allows `PUT` from the app's domains with the headers `content-type`,
  `content-length` and `x-amz-checksum-sha256`.
- Create an access key that may only `PutObject`, `GetObject`, `DeleteObject`,
  `GetObjectTagging` and `ListBucket` on that bucket. Set `FILES_S3_BUCKET`, `FILES_S3_REGION`,
  `FILES_S3_ACCESS_KEY_ID`, `FILES_S3_SECRET_ACCESS_KEY` in the hosting project.
- Switch on GuardDuty Malware Protection for S3 for the bucket and set `FILES_SCAN=guardduty`.
- Confirm: `pnpm test:live files` passes with those variables (it uploads the EICAR test file
  and expects it to be blocked).
- After the variables are set, run `pnpm files:move-logos` once (it copies existing logos to
  the bucket; it can be run again).
- Decide which plan gets `records.history`, `records.relations` and `files.attachments`, and
  add them to that plan in `tools/seed/platform.mjs`. Switch `files.attachments` on only after
  the bucket variables are set.
- Decide whether the bought download domain is put in front of the bucket (a CDN with signed
  links). Until then download links point at the bucket's own host, which is not the app's
  domain.
- After the release that carries this part, `pnpm db:online` must run (steps `0300` and
  `0301`).

## 9. Tests and measurements

Suites (none frozen):

| Suite | Proves |
| --- | --- |
| `packages/records/test/history/` | one row per write; masking; paging; system writes |
| `packages/records/test/merge/` | the rule of D5 case by case, and 200 generated pairs of concurrent saves: no accepted change is lost, and each field ends with the last accepted value |
| `packages/records/test/commands/` | each write sent three times gives one version step; `key_reused`; two equal requests at once |
| `packages/records/test/links/` | sync, `block`, `clear`, `cascade`, the blocked cascade, a cycle of cascades ends |
| `packages/records/test/unique/` | 50 parallel creates of one value give one record; states; free on delete; no case difference |
| `packages/records/test/numbering/` | 50 parallel creates give 50 different numbers; fill |
| `packages/records/test/attachments/` | claim rules, detach |
| `packages/server/test/files/` | upload, complete, scan, info, download, sweeps, metering, logos through both stores |
| `packages/server/test/record-jobs/` | the handlers, each run twice |
| `packages/server/test/online/0300_record_versions.test.ts`, `0301_record_links.test.ts` (in `packages/server`, like the test of step `0002`, because the tools import several packages) | a run stopped after the first page and resumed gives the same rows as one run; a second run changes nothing |
| `packages/server/test/isolation/part-03.test.ts`, `isolation-inputs/records-part-03.ts`, `files.ts` | section 5, K1 |
| `packages/permissions/test/matrix/part-03.test.ts` | section 5, K2 |
| `e2e/records-merge.spec.ts`, `records-history.spec.ts`, `records-relations.spec.ts`, `files-attachments.spec.ts` | two browsers saving one record; the history panel; a related list and a delete rule; upload, scan, open, and a blocked EICAR file |

KPIs: K1 (0 leaks, seven more tables and eight more procedures covered); K2 (100 % of the frozen
cases plus at least 120 new ones); K4 (`pnpm rehearse:upgrade` with the two online steps); K3
and K6 must not get worse (a save now writes more rows, and the shell must not grow by the new
widgets); K5 and K7 are not touched but are measured if a step changes what they measure.

Acceptance commands of the part:

```
pnpm verify
pnpm test:e2e
pnpm test packages/records/test/history packages/records/test/merge packages/records/test/commands
pnpm test packages/records/test/links packages/records/test/unique packages/records/test/numbering packages/records/test/attachments
pnpm test packages/server/test/files packages/server/test/record-jobs packages/server/test/online
pnpm kpi:k1 --gate && pnpm kpi:k2 --gate && pnpm kpi:k4 --gate
pnpm kpi:k3 && pnpm kpi:k6 --gate
pnpm accept:run --only verify,test:e2e,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict
```

## 10. Interfaces other parts rely on, and assumptions

**Stable for later parts**

- Tables and columns of section 3. `record_versions` is the history S5 partitions and F12
  encrypts; `changes` keeps the form of records.md §6.12.
- `store.history`, `HistoryEntry`; `ConflictError.fields`; `ReferencedError`.
- `claimCommand`, `completeCommand` in `@erp/db`: any later command (F5, F13, V1) can use them.
- `ObjectStore` and `scanFile` in `@erp/server/adapters`; `tenant.file_objects` with its
  `kind` column: a later part stores its own files (generated PDFs, exports, documents) by
  adding a kind and its own access check. Every download goes through `signDownload`.
- Field options `unique`, `onDelete`, `autoNumber`; field types `multiReference`, `attachment`.
  F4 and L1 build number patterns on top of `autoNumber` and `record_counters` (a counter row
  per field; a scheme per year or entity needs a wider key, which is theirs to add).
- Jobs `records.links.apply`, `records.unique.build`, `records.number.fill`, `files.scan`;
  event `files.scanned`; metric `storage_bytes`.
- K2 reads `packages/permissions/test/matrix/*.test.ts` in addition to the frozen suite.

**Assumed about part 2** (`docs/design/part-02.md` did not exist when this was written; T03
starts only after T02A is merged, so the planner reads the real interface then)

- A job is queued inside the transaction of `commitChange` through the outbox, with a name and
  a payload of identifiers: today `enqueueJob(tx, name, payload)` in
  `packages/server/src/adapters/jobs.ts`, topic `job.<name>`; decision 016 calls it `enqueue`.
- A handler is registered per job name and per event topic (today `outboxHandlers` in
  `packages/server/src/cron.ts`, where a key may be a topic such as `record.deleted`). It gets
  the delivery id, the tenant id and the payload, runs for that tenant, may run twice, and is
  retried with a growing delay when it throws. If part 2 offers no handler per event topic,
  the two event handlers of 4.6 are called instead from the places that commit those writes in
  `packages/server` (after `publish`, `rollback`, `commitVersion`; after `store.remove`).
- Something runs once a day per tenant (today the `jobs` list of `cron.ts`).
- The record store keeps reaching record rows through `tableOf(type)` and `rowColumns(type)`,
  and a record keeps the system values of records.md §1.6. This part adds no column, index or
  trigger to `tenant.records` or `tenant.rt_*`.

**Taken from the designs of parts 1 and 4** (both existed when this was finished)

- Part 1: `maintainIndex(tx, view, record)` in `packages/records/src/store/index-entries.ts`
  is called by create, update and remove in their transaction; this part's writes, merged and
  system writes included, call it where they call `syncSearchIndex`. `multiReference` and
  `attachment` are not index types. Procedures carry `effect` (4.4).
- Part 4: configuration format 2 only adds optional members and reads every format-1 document
  unchanged, so the field options and types of this part are members of the one field body
  that both versions share. Part 4 stores files of the kinds `logo` and `app_icon` through
  `storeFile` and `readFile` only (D15). Part 4 also makes `tools/kpi/k2.mjs` run a suite of
  its own beside the frozen one; both additions are kept when the tracks merge.

**Not done here and left to the named owner**: the three side tables of F1 are plain tables.
DATA_MODEL wants links and unique keys in 32 hash parts like the split records table. They can
be moved later by the recipe T02B uses for `records` (a new table and a copy); S5 (part 11)
takes `record_versions` into month partitions.

## 11. Corrections

- **Split.** F1 and F2 cannot be built at the same time without touching the same files (D1).
  One track, one spec.
- **Steps.** `autobuild/tracks.json` says 13 steps for T03. The outline has 27. The part is
  larger than the roadmap's sizes: about 7,000 lines of code and 5,000 of tests (roadmap: 5,500
  and 4,300), because many-to-many needs a field type of its own with its widgets, existing
  records need numbers, and the unique check needs a state and a job.
- **Needs.** `needs: ["T02A"]` is right. T01 (item 1.3) and T02B also edit
  `packages/records/src/store/write.ts` and `get.ts`. No `needs` is added, because T03 keeps
  its logic in new files; whichever track merges later repeats a small merge there. The chain
  session should expect that conflict. T13A (F17) and T14 (L1) need only the F1 half; since the
  halves cannot be split, they wait for all of T03.
- **Roadmap, F1.** "Existing references must be copied into the relations table in the same
  migration": not possible in SQL (3.2); it is online step `0301`, in the same release.
- **DATA_MODEL section 6.** The system column `number` and its index are not built (D11);
  `record_link`, `record_unique_key`, `record_version` are named `record_links`,
  `record_unique_keys`, `record_versions`; `attachment` and `file` are one table,
  `file_objects`; none of the new tables is partitioned in this part.
- **BUILD_ORDER, part 3.** "A field can be marked unique only once its duplicates are gone" is
  met as: the mark takes effect once the check finds no duplicate (D10). The row should also
  name a second change people notice: a link to a deleted record becomes empty.
- **Decision 021.** "Into quarantine" is a status, not a second place (D13). "The uploader is
  told" is the status shown in the app plus the event `files.scanned`; an e-mail waits for the
  group that builds notifications.
- **REQUIREMENTS section 3**, the separate download domain: served by the bucket's own host
  until the owner decides on a CDN (D16, section 8).
- `packages/db/online/0001_example.ts` is still in the folder of real steps on this branch
  (part 0 moves it). Nothing here depends on it.
