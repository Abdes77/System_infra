# Part 12, T12I: audit chain, erasing and exporting one person, retention (design as corrected, 1 January 2027)

This document replaces sections 2.31 to 2.35, 3.1 (`1203`), 3.2 (`1240`, `1241`), 4.3 (rows `privacy.*`, `retention.*`), 4.4 (rows of T12I) and 5.2 (T12I) of `part-12.md` wherever the two differ. The requirements are `autobuild/specs/T12I/SPEC.md` (Q12.103 to Q12.124). It was written against `main` at 5a021f0f7 and T12H's branch at 2cb2f80cb (17 of its 34 steps done). **[T12H]** marks what must be read again when T12H is in `main`.

Words: the **subject** is a record that stands for a person (a lead, a contact); a **member** is a user of the workspace; a **copy** is another record that repeats data of the subject.

## 1. What changed, and why

| # | Design of 9 December | What the code says now | Now |
| --- | --- | --- | --- |
| 1 | `tenant-tables.ts` is made here and gets `person` | It exists since TRST1 and holds the restore kinds of 181 tables | A file of its own, `person-tables.ts` (section 6) |
| 2 | Grants to `erp_ops` by name | **[T12H]** a tenant migration names neither staff role; `staff_reach.staff_role()` gives it | `execute format('grant ... to %I', staff_reach.staff_role())` |
| 3 | `detail_hash` of the detail, kept after a redaction | The hash of a phone number can be guessed in seconds, so it would keep what was erased | A random salt for each entry, deleted by the redaction (section 2) |
| 4 | Times in milliseconds, JSON numbers from JavaScript | The database keeps microseconds; large numbers lose digits | Hashes are made from text the database writes |
| 5 | Order `(at, id)`, every 300 s for every tenant | The old table has no index on `at`; 300 s for 5,000 tenants are 17 jobs a second; each run's own audit row would feed the next | Order by id, every hour, and nothing is written when nothing is new, by a write path without an audit row |
| 6 | Redact the fields a `tenant.erasures` row names | Parts 50, 52 and 54 need the same for their own erasures (A12-54-2) | One list for all: `tenant.redactions` and `redactLater` |
| 7 | Hook `privacy.erasures` | `record_versions` goes back with a restore, so redacted history returns | A second hook `privacy.redactions`, and a lock between an erasure and a restore |
| 8 | Clear through the admin's store `update` | `update` cannot empty a required field, skips computed and locked ones without a word, cannot reach a deleted record, and writes the old values into the history once more | One function of the record store that empties (section 4) |
| 9 | Fields tagged `personal` | No field of the templates has the tag. Giving it to them would take names and e-mails off every offline device (`device/digest.ts`) | The proposal goes by field type as well; the templates stay as they are |
| 10 | One record | The person is copied into conversations, messages and bookings; a merged lead keeps everything; the inbox would make the lead again from its identities | Sections 4 and 5 |
| 11 | Retention defaults 30 days and 7 years | `platform_api.workspace_end` decides: 90 days (30 for a trial that never paid) | Section 9 |
| 12 | Tables of a member are deleted | Some hold what the company needs; some run as that person | Section 7 |

## 2. The chain

**Tables** (`tenant/1240_audit_chain.sql`, all three restore kind `keep`):

```
tenant.audit_chain (tenant_id, seq bigint, kind text check (kind in ('entry','redaction')),
  audit_id uuid not null, redaction_id uuid, walk_id uuid, audit_at timestamptz not null, meta_hash bytea not null,
  detail_hash bytea not null, salt bytea, prev_hash bytea not null, hash bytea not null,
  late boolean not null default false, chained_at timestamptz not null default now(),
  primary key (tenant_id, seq))
  unique index audit_chain_entry_idx (tenant_id, audit_id) where kind = 'entry'
  unique index audit_chain_redaction_idx (tenant_id, audit_id, redaction_id, walk_id) where kind = 'redaction'
  index audit_chain_audit_idx (tenant_id, audit_id, seq)
tenant.audit_chain_state (tenant_id primary key, after_id uuid, look_after_id uuid, looked_at timestamptz,
  look_began_at timestamptz, updated_at timestamptz)
tenant.audit_redactions (tenant_id, audit_id uuid, redaction_id uuid, walk_id uuid, at timestamptz default now(),
  primary key (tenant_id, audit_id, redaction_id, walk_id))
```

Rights: `audit_chain` insert and select for the client role, select for the staff role; nobody updates or deletes. `audit_chain_state` select, insert, update for the client role, select for the staff role. `audit_redactions` **select only** for both: only the redaction function writes it, so an app role cannot claim a redaction that never was.

**What is hashed.** `audit_rows_text`: a select of `packages/db/src/logs.ts` that gives for each row the text of each column, made by PostgreSQL: the time as UTC with six digits, `detail::text` of the `jsonb` (its key order and numbers are the database's own and stable). `metaHash` = SHA-256 over the length-prefixed texts of id, at, actor_user_id, actor_staff_id, action, object_kind, object_id, request_id (null has its own mark, so null and `''` differ). `detailHash` = SHA-256(salt ‖ detail text), a missing detail and the JSON value `null` being the same text (`coalesce(detail, 'null'::jsonb)::text`), since an archive line cannot tell them apart. `hash` = SHA-256(prev ‖ seq as 8 bytes ‖ kind ‖ audit_id ‖ redaction_id ‖ walk_id ‖ meta ‖ detail); the first `prev` is 32 zero bytes. The salt is 32 random bytes and no part of `hash`, so it can go without breaking the chain. Archive lines are `to_jsonb(row)`; the text of their `at` and `detail` is made by PostgreSQL again from the line (`jsonb_populate_record`), never by JavaScript.

**Extending.** Job `audit.chain.extend`, hourly for each tenant, `mayWait`, feature `core`, account `records`, queue `bulk`. It first reads whether there is anything new and ends without a write when not. Otherwise, in one transaction: `insert ... on conflict do nothing` of the state row, then lock it for update (two runs at once: the second waits, then finds nothing), rows with an id after `after_id` and before `uuid7Floor(now - 60 s)` in id order, 5,000 at a time, `again` while there are more; then one redaction entry for each row of `audit_redactions` that has none, joined by `redaction_id` and `walk_id`.

**Late rows.** An audit id is made before the commit, so a row can appear behind `after_id`. Each run looks at the last 48 hours of ids again. Once a week, on a day and hour taken from a hash of the tenant's id so that the fleet does not walk together (`look_began_at`, `look_after_id`, `looked_at`), the job walks over every audit row in both tables in id order and chains what is missing with `late = true`; ids that are no version 7 (made in SQL) are found here too.

**The write path.** `commitChange` writes an audit row, which the next run would chain, for ever. `packages/db/src/audit-chain-write.ts` has one function, `extendAuditChain(db)`, on the package's internal write transaction like the outbox's (`runOutboxTransaction`). It can write these two tables and no other. It is an exception to "writes only through `commitChange`", named in `docs/contracts/tenancy.md` section 5 with its reason and its own review.

**Anchors** (`platform/1240_audit_chain.sql`): `platform.audit_anchors (tenant_id, day, seq, hash, at)`, key (tenant_id, day), no update or delete for any app role, no foreign key, so it outlives the tenant by the years its audit log is kept. Daily job `audit.chain.anchor` calls `platform_api.audit_anchor_put(tenant, day, seq, hash)` on the client role: only for the day it is now in UTC, `on conflict do nothing`. Each anchor is compared by itself, so a wrong one is an alarm and blocks no later one. `erp_admin` loses insert, update and delete, which the default privileges give it. **[T12H]** `erp_ops` may call six platform functions; this one is not among them and need not be.

**Redaction entries.** The redaction (section 3) deletes the salt of the row's entry and of earlier redaction entries of that row in the statement that empties the detail, and writes `audit_redactions`. The next run adds the entry of kind `redaction` with a new salt and the hash of the detail as it is now. One row of the list can touch an audit row again when a field was added to it later: each walk that really changed the row writes its own row of `audit_redactions` and gets its own entry; the last one counts.

**What the chain proves, and what not.** It finds every change, removal or reordering of a chained row that no redaction touched, and a chain rewritten behind the last daily anchor. It does not find: what somebody with the owner's rights on the database changes between two anchors and carries through the whole chain; a row removed in its first hour; **and it no longer proves the content of a row that was redacted.** The same owner could give any row the marks of a redaction and new content. So for a redacted row the verifier checks more than the hash (section 10), and the number of redacted rows is shown with its growth, next to the erasures that explain it. A change to an old row is found within 90 days, or at once when staff ask; one since the last run within a week. The texts for staff and the documents say this.

## 3. The list of redactions

`tenant/1241_redactions.sql`:

```
tenant.redactions (tenant_id, id uuid, for_id uuid not null, type_id text not null, record_id uuid not null,
  field_ids text[] not null, writer text not null default 'other', state text not null default 'pending' check (state in ('pending','done')),
  walk_id uuid, at timestamptz not null default now(), done_at timestamptz,
  primary key (tenant_id, id))
  unique (tenant_id, for_id, type_id, record_id, writer); index (tenant_id, state, id); index (tenant_id, type_id, record_id)
```

Kind `keep`, ids only. `redactLater(tx, { forId, typeId, id, fieldIds })` in `packages/server/src/privacy/redactions.ts` upserts one row for each `forId`, type, record and writer with the union of the fields, sets it pending and its `walk_id` empty. `forId` is the id of the **person** (the record, or the user), not of an erasure: rows of every module about one person share it. `writer` is the key of the module that asks (an optional addition to A12-54-2); without it `other`, never `privacy`, which is T12I's alone. `at` is the last time a module asked for it; the walk and a restore never change it. This is A12-54-2 word for word; TSAL0, TPREP1 and TWRK1 take it from here. `type_id` `'$audit'` names one audit row (`record_id` = its id) and `field_ids` keys of a closed list: `invitation.cancel: email`; `email_sender.*: address`; kind `file`: `name`; offline devices: `label`. No other key can be given: the function refuses it, not TypeScript alone.

Rights: the client role selects, inserts, and updates `field_ids`, `state`, `walk_id`, `at`; a trigger refuses it every other change, the state `done`, and any `walk_id` but null. The staff role selects. Nobody deletes.

**The function** `tenant_fn.redact_walk(p_tenant_id uuid, p_walk_id uuid, p_limit int)` (`tenant/1242_redact_walk.sql`): security definer, `search_path = pg_catalog, tenant, pg_temp`, executable by the staff role of the database alone. It names no type, record or field: these come from the pending rows, so nothing can be redacted that is not on the list, and an admin can read the list. The audit tables have no index by record, and a person with 50,000 messages has 50,000 rows on the list; so it is **one walk over the audit log for all pending rows together**, not one search for each:

The function keeps its place itself, in `tenant.redaction_walks (tenant_id, walk_id, stage, place jsonb, began_at, ended_at)` (restore kind `keep`, written by this function alone), so no caller can skip a part. Stages:

1. The first call with a new `walk_id` begins the walk and alone marks rows: every pending row gets this `walk_id`.
2. The history of these records is emptied by its key (type, record), `p_limit` rows at a time.
3. Then the audit rows of both tables in id order, `p_limit` read at a time, each compared with the rows of this walk.
4. At the end the rows that still carry this `walk_id` become `done`. A row that `redactLater` touched meanwhile has lost it and stays pending for the next walk.

It replaces each value of the named fields in `changes` by `[{"$erased":true},{"$erased":true}]`, keeps the keys (`changedSince` reads them), changes both audit tables alike (the log switch compares twins), writes `audit_redactions`, deletes the salts, and answers how many rows it changed and whether the walk has ended. It works for a record that is deleted or gone and for a field the schema no longer knows.

**The old copy of a moved workspace.** A workspace moved to the split tables keeps its old rows in `tenant.records` and `tenant.record_index`, which no role of the app may change any more. A workspace put back on the old tables keeps its rows in the split ones in the same way. `drop_other_copy(p_type_id, p_record_id)` (same file; client and staff role, for the tenant that is set alone) deletes the row and the index rows of one record in the tables that are **not** in use, in state `split` and in state `legacy`, only when the record's row in use exists. It stands in a schema the client role may use, as `feed` and `hosting` do, never in `tenant_fn`, where tenancy.md 1.5 and the isolation probe allow the client role nothing. `eraseRecordValues` calls it. Going back to the old tables copies what is missing from the new ones, so nothing is lost.

**The operation** `redact` (lifecycle runner `packages/server-admin/src/lifecycle/redact.ts` **[T12H]**): one walk after the other until no row is pending, the walk's id in the operation's cursor, each slice in one transaction through `commitChange`: first the shared restore lock (not granted: stop until the next tick), then the function. When no row is pending it writes the event `privacy.redacted`. The client role asks for it with `platform_api.tenant_operation_request(tenant, 'redact', user)`, which refuses every other kind; `requested_by` stays null (it is a staff id) and `reason` is `tenant:<user id>`.

**Until it is done** the history of a record would still show what was erased, for minutes. So `store.history` answers the erased mark for the fields of a pending row: one indexed read.

**The other tables** (`tenant/1243_privacy.sql`, kind `keep`): `erasures (tenant_id, id, for_id, parent_id, kind, type_id, record_id, user_id, field_ids text[], choices jsonb, search_keys jsonb, state, progress jsonb, counts jsonb, error_code, requested_by, requested_at, touched_at, looked_again_at, done_at)`, states `running`, `redacting`, `done`, `failed`, one open row for a person; `erased_users (tenant_id, user_id, erasure_id, erased_at)`; `person_exports (tenant_id, id, requested_by, subject jsonb, state, file_id, error_code, created_at, done_at, expires_at)`. Rights: the client role selects, inserts and updates `erasures` and `person_exports`, and selects and inserts `erased_users`; the staff role selects all and updates `search_keys`, `state`, `touched_at` of `erasures` (the hook). Nobody deletes.

**The lock with a restore.** `packages/server/src/privacy/restore-lock.ts`, `lockAgainstRestore(tx)`: `pg_try_advisory_xact_lock_shared(hashtextextended('erp.restore:' || tenant, 0))` before the first row lock of the transaction; refused: `restore_running`. The swap takes the same key exclusively at place 3, which `restore/swap.ts` keeps free for it, directly after its run's own lock. Two conditions of the keeper (board order 313): the eraser tries before its first row lock, and an undo goes through the same swap.

**The hooks** (registered where the server starts a restore, `packages/server-admin/src/restore/privacy.ts`), in this order inside the swap:

1. `privacy.erasures`, for the erasures that are not `done`, or whose first change **or last work** (`touched_at`, `looked_again_at`, an `at` of their rows on the list) is later than the restore point less the margin of one hour that `restore/deleted.ts` uses (one that ended before is in the copy already, and what people wrote since must stay). Of several erasures of one person only the newest is opened again, with the fields and choices of the older ones added. In **every** state, `failed` too: the first change of each was done. First it collects e-mails, phones and the label of the person's record as the copy brought it back and **adds** them to `search_keys`, replacing nothing; then it empties each record that the list has for this person with `writer = 'privacy'` and an `at` in that time (section 4, `index: 'later'`, no event, the schema read through the swap's transaction), then T12I's own places that go back with a restore. It calls no registered eraser of another module and touches no row another module wrote: each has its own hook.
2. `privacy.redactions`: every row pending, through `tenant_fn.redactions_reopen(p_tenant_id)`, for the staff role and the tenant that is set: `at` stays, and `walk_id` is emptied, so that a walk that a swap interrupted cannot mark a row done whose history has just come back.

Both names stand in `REPLAY_REQUIRED` (`erasures`, `redactions`): without its hook every restore is refused, so table `erasures` and the hooks are one step (T12IS05b); `redactions` is asked for from that step on. The staff role may not write the record index, so the swap leaves it to job `privacy.after-restore`, which hears `tenant.restore.applied`: it brings the index and the search of these records in line, sends `formula.values.changed` for them (a stored formula of another record may hold the name again, and inside the swap no event was sent), empties `done_at` and `looked_again_at`, asks for the redaction, and (from T12IS08b on) runs each of these erasures again from its second part, which finds copies that the restore brought back and that were not on the list. Until it has run, minutes after the swap, such a copy can be seen; the documents say so.

The places come in through `@erp/server/privacy/restore`, a light entry that `restore/engine.ts` and `pnpm tenant:restore` can load without the whole server. A place the list of section 6 calls restored and that is not registered makes the hook throw, so none is missing in silence. `registerRestoreExcludedUsers` names the erased members who are no members again.

## 4. Emptying a record

`packages/records/src/store/erase.ts`, exported as `@erp/records/erase`, and a check lets only `packages/server/src/privacy`, `packages/server-admin/src/restore/privacy.ts` and tests import it:

`eraseRecordValues(tx, schema, { typeId, id, fieldIds, actor, goneFields?, index?: 'later', event?: false })` → `{ found, erased: fieldIds, files, refused?: 'posted_document' }`

It takes no policy: whether this user may erase this record is asked by the procedure before, with `mayErase(ctx, typeId, id)` of the same file: the conditions of reading and updating, on the row whether it is deleted or not (`mayWrite` sees live rows alone). It holds the row `for update`, also when the record is deleted; empties the fields in every place of the row (column, `data`, `data_long`, a typed table's columns and `extra`), required fields and read-only ones included; computes stored fields again with the store's own `computeStored`; removes the entries of the search, the record index and the unique keys; lets go of the files of attachment fields; with `goneFields: true` **removes every value of a field the type no longer has** (removing a field keeps its values, its index entry and its history), and answers those ids too, so that they go on the list: for the subject, its twins and declared copies; on any other record only such a value that equals a key; drops the copy in the tables not in use (section 3); raises the version; writes one history row and one audit row whose `changes` hold the erased mark and **never the old value**; sends `record.updated` with `erased: true`. Workflows, webhooks and the assistant's reactions skip such an event; open pages, formulas and devices follow it. Inside a swap no event is sent. A record already empty gets no new version and no event, but its other copy is dropped and the named fields go on the list all the same: its history may hold them. A value the type's formula would fill again from the erased ones is empty too; one that reads other records is calculated as always; on a deleted record text results are emptied, since nothing calculates them again. A posted or reversed document and its lines are refused; the database's own guards stand behind that.

An empty required field is a state the store does not make today. Reading shows it empty; the next save of the record asks for it, as for a field that became required later.

## 5. Erasing a person who is a record

**What is proposed.** Of the subject's type: fields tagged `personal` (effective tags), and every field of type text, long text, e-mail, phone, address and attachment that is not computed or numbered. Numbers, dates, choices and relations only with the tag. Values of fields the type no longer has are one line of the proposal. The admin may add and take away; an e-mail or phone field cannot be taken away.

**Who may.** Grant `manageMembers`, a fresh sign-in, feature `privacy.requests`, and the right to update this record. A field to be emptied that this admin may not write: refused with `fields_locked` and the number of such fields, never skipped in silence. Each record of `alsoRecords` passes `mayErase` by itself; one that is refused and one that does not exist give the same answer. Free text chosen in `linked` is emptied only on records this admin may update; the others are counted. In the preview types the admin may not read are added up in one number without a name. What the modules declare as copies, and equal values, are emptied without asking for the right on each: leaving the person there would be worse, and the answer gives their number alone.

**A merged lead.** When the subject was merged into another (`merged_into`), the kept one holds the person: refused with `merged` and the id of the kept lead, if the admin may read it. The erasure starts there and takes the merged ones along. This refusal is the procedure's, not the change's, which twins go through; an `alsoRecords` id that was merged into somebody else is refused before the first change.

**The first change**, in one transaction: `lockAgainstRestore`; the record `for update`; the **keys** collected (below); `registerSites()` and `eraseSitePerson(tx, typeId, id)` (board order 1395: before the record is emptied; on `entries_moved` the whole change again, three times, then `CONFLICT`); the registered erasers in their order (`runPersonErasers`); `eraseRecordValues`; `redactLater` for the record and for the audit rows of its files; the row of `tenant.erasures`; the event `privacy.erasure.requested`. `markStagingStale(tx)` once.

**The keys of a person** (`search_keys`): every e-mail and phone the record holds, and those it held before by its history, normalised (`normalizePhoneKey`), and the value of the type's `labelFieldId` as the name. An earlier address that another live record has now is shown in the preview and not used unless the admin says so. They are in plain text in `tenant.erasures`, for the staff and client role of this workspace alone, and go out of every export. From here the person's own record is empty and the admin has an answer.

**The second part**, job `on.privacy.erasure.requested`, in slices, each slice one `commitChange(ctx.db, ...)` that begins with the lock, progress in `tenant.erasures.progress`:

| Slice | Does |
| --- | --- |
| `twins` | Leads merged into the subject (`merged_into`) and the records the admin named besides (`alsoRecords`) each become an erasure with `parent_id` and go through the same change, one record in one change |
| `copies` | Records that point at the subject, as the modules declare them: `registerPersonCopies({ key, types(db) })` answers, from the module's own binding, the type, its fields and **how its records are found**: by a relation field, or by `find(tx, who, cursor)`. The inbox declares conversation and message (through its conversation). The booking type has no relation to the person: the schedule finds bookings by its holds (`caller_kind = 'inbox_lead'`) and by an equal e-mail or phone in its bound fields; an equal phone alone, with another e-mail in the booking, is another person's booking and stays (the rule of TWS8 for leads). **Relation fields are looked up in the record tables, deleted rows included**, not by `record_links`, which a deletion empties while the values stay. Every other record that points at the subject: a field whose whole value equals a key is emptied; its free text is emptied only when the admin chose that type in the preview |
| `places` | T12I's own places (section 6), 500 rows at a time |
| `again` | After the commit: `eraseSitePerson` once more; the keyed places searched by e-mail **and** phone (1457); the record and its copies looked at once more, since a job that waited may have written |
| `files` | The bytes in the object store, outside any transaction; then `name` is emptied and `deleted_at` set (no role deletes rows of `file_objects`) |
| `redact` | Asks for the operation; state `redacting` |

`on.privacy.redacted` sets an erasure `done` when nothing with its `for_id` is pending and every child is done. `failed` means: the first change was done, something after it was not; the daily job takes it up again, as it does what has not moved for an hour. 24 hours after `done` that job does the slices `copies`, `places` and `again` once more and then empties `search_keys`; nothing else empties them.

**Later looks take only what was there.** The person may write or book again the next morning, and that is a new contact. Each look after the first change, and the second part after a restore, takes only rows, records and values created or received not later than the first change plus ten minutes (the time a job that was already running may need); the record itself is looked at again only within these ten minutes. Before an earlier address is used again, it is asked again whether another live record has it now, unless `choices` says the admin allowed it.

The first change also ends finished and running exports of this person: the file goes, a running job stops at its next part.

**What stays in plain text, and how long.** `search_keys`, about a day. No hash of an address is kept by T12I: a restore gives the keys back with the record, and the hook reads them there.

**What is never touched**, and is said in the answer as a code with a number: posted invoices and their files, amounts and references of payments (the address on them goes), VAT checks (bookkeeping law; Bokföringslagen 7 kap. 2 §: to the end of the seventh year after the year); audit months already in archive files; backups; what other systems got (calendar, mail provider, webhooks): GDPR article 19 makes telling them the company's duty, and the answer lists which kinds there were. The hash in `email_suppressions` stays, since without it mail would go to the person again.

**When a record is removed for good.** Nothing does that today (`record.deleted` is the bin), and T12I does not build it: an erasure leaves an empty record. Board order 1482 therefore stays a condition on whoever builds such a removal; the line goes into `docs/HOWTO.md`.

**TWS3.** Its `eraseSitePerson` will call `forgetVisitorsOf` by itself (TWS3S11). T12I calls `eraseSitePerson` alone and never `forgetVisitorsOf` or `siteVisitors.forget`, so nothing is done twice. The order of locks with visitors is checked when both are in `main`.

## 6. The list of places

`packages/db/src/person-tables.ts`: `PERSON_TABLES: Record<table, { subject: Rule; member: Rule }>`, a `Rule` being one of `none` (no person), `ids` (only an id that names nobody afterwards), `follows` (made from the record), `expires:<days>`, `law`, `place:<key>` (T12I empties it) or `module:<key>` (a registered eraser or `eraseSitePerson`). A test fails when a table has no entry; the second, in packages/server, when a key has no place or eraser. Data outside tenant tables (sign-in, platform tables, object store, job queue) has a second list in the same file, `PERSON_ELSEWHERE`, with the same rules.

Places for a subject (`packages/server/src/privacy/places/`): **files** (`file_objects.name`, bytes at once, not after 30 days); **comments** (body and mentions of comments on the record); **prints** (`print_outputs.vars`, `error`, the file); **inbox** (`inbox_identities`, `inbox_identity_keys`, `inbox_widget_sessions`, `inbox_lead_assessments`, `inbox_messages.payload`, `inbox_threads.external_thread_id`; external ids of messages stay 30 days, so that a repeated delivery is known and does not bring the person back, then the daily job empties them); **portal** (`portal_users` with codes and sessions, `portal_links`); **workflows** (`vars`, `input`, outputs, approval titles, script outputs and logs of runs on the record); **mail** (`email_messages.recipient`); **payments** (`forgetPayer` for each order, booking or invoice of the person: it takes the reference, not the person, so the place collects the references from the copies and the keys from `payments.email`); **assistant** (`ai_messages`, `ai_proposals`, `ai_conversations.title` whose grounds or record name the subject; `shared_screens` with the record or an address of the person); **imports** (`intake_links.source_key`, staging, finished `import_chunks`); **notices** (`notifications.text`, `subject`); **calendar** (`schedule_holds` keys, only after the bookings were found by them). **own notes**: `erasePersonalOnRecord` when TUP2 is in `main`.

## 7. Erasing a member

`privacy.eraseMember { userId }`: grant `manageMembers`, fresh sign-in, feature. Refused: oneself (`erase_self`), the last holder of `manageMembers` (`last_admin`), the person of `signin_policy.break_glass_user_id` (`break_glass`), and while an import schedule, an intake project or a waiting workflow run acts as this person (`runs_as_member`, with the numbers; the admin hands over or stops them). Somebody who left long ago can be erased; an id that never belonged to this workspace answers `NOT_FOUND`, like one that does not exist.

It takes the path of `members.remove` first (its functions, no second one), then in the same job as section 5: the registered member erasers; `forgetPersonal`; deletes the rows of the member's places (notifications and their settings, push, assistant settings, conversations, turns, files, proposals, voice recordings, shared screens and openings, SSO identities and codes, directory user and group rows, experiment units); replaces names and labels (`offline_devices.label`, which may not be empty, by one neutral word; sender names that are the member's); `redactLater('$audit', ...)` for the audit rows with the member's address; writes `tenant.erased_users`. Own comments keep their text and lose their name (owner question 3). The sign-in account on the platform is not the company's to delete, and the answer says so. If the company's directory still sends this person, the next synchronisation makes them again: `directory_active` in the answer.

**"Erased person".** The id stays in records and logs. `listPeople({ ids })` and `userNames` (the two roots of every display) answer an erased id with `erased: true` and no name, before the fallback to the e-mail; the word comes from one key of the catalog. Searches never return it. Somebody invited again is a member and shown with the name again.

## 8. Exporting one person's data

`privacy.exportPerson` for a record or a member: a `bulk` job as the requesting admin, through that admin's own store, no `systemPolicy`. One JSON file (`format: 1`): the record with labels, its history, copies and linked records (at most 10,000 of a type, then `truncated`), and one section for each place of section 6 that has a collector; a place without one has a reason in code. What the admin may not see is left out, and the file and the answer say that something is missing, not what. Colleagues' own notes: the fixed sentence of `part-47.md` section 7. File kind `person_export`, 7 days, for the requester alone (`privacy.download`, a signed link each time, fresh sign-in, asked again whether the requester is still an admin), then the daily job removes it. An erasure of the same person removes finished exports of that person.

GDPR article 15 asks for a copy, article 20 for a machine-readable one: this file is both. Article 12(3) gives one month: `privacy.requests` shows each request with its age.

## 9. Retention

`retention.get` and `retention.lengthen`, feature `privacy.retention`, grant `manageMembers`, fresh sign-in to lengthen. `platform_api.retention_get(tenant)` answers what really counts: `workspace_end(tenant).keep_days` and the audit years. `platform_api.retention_lengthen(tenant, days, years, user)`, in the order of locks of `lifecycle.setRetention`: the tenant's row, then the upsert with the greater value (a tenant: at most 3,650 days and 30 years; a greater value staff set stays), then a waiting automatic deletion by the two rules of `setRetention` (cancelled as `extended` when the new day is more than seven days away, else moved, never sooner than seven days after its notice), then `expires_at` of the registered files: the later of the old and the new. `updated_by` is a staff id: it becomes nullable, `reason = 'tenant:<user id>'`. A lower value changes nothing and is no error. Shortening is asked of staff. It replaces nothing of `main`, but it reads functions of 5990 to 5999, so its number is above them (6006 or what the chain session names). These are platform values for a tenant that may be gone, so they are not in the settings registry.

## 10. Verification

Operation kind `audit_verify`, runner `lifecycle/audit-verify.ts` **[T12H]**, in slices with a cursor, in two walks: **links** (the chain by `seq`: each `hash`, each `prev`, each anchor) and **rows** (by audit id, both at once: entries against rows of the two tables, then of the archive files, whose `sha256` is checked first). Result `{ ok, state: 'verified' | 'notReady', checked, late, redacted, redactedSinceLast, redactionPending, notRead, firstBad?: { seq, reason } }`, reasons `meta`, `detail`, `missing`, `link`, `anchor`, `file`, `redaction`, `unanchored`, `behind`.

Rules:

- **Redacted rows.** An entry without a salt needs a row in `audit_redactions` with its `redactions` row. Without a redaction entry yet it counts as `redactionPending`, and as a fault only when a run of the extending job that began later has ended. With one, the last entry's hash must fit, and every field that the `redactions` row names **and this audit row has** must hold exactly the erased mark (while the list row is pending again this counts as `redactionPending`); a row with `writer = 'privacy'` must have an erasure. Anything else: `redaction`.
- **Missing.** A row without an entry is `missing` only when a full weekly look that began after the verifier first saw it has ended without it. Before the first full look the answer is `notReady`. And so that a stopped job is not taken for health: an open workspace with a row older than 48 hours without an entry and no full look ended in the last 14 days (counted from the reopening or the release, if later; a time in the future does not count) is `behind`. A closed workspace has no jobs: rows after its closing are counted as `notRead` and come into the chain by the first full look after a reopening.
- **Anchors.** Each is compared by itself. Entries older than 48 hours with no anchor behind them, in a workspace that has been open for 48 hours: `unanchored`.
- **Files.** The rule of `registeredMonths` (`archive-look.ts`): expired only when `expires_at < removed_at` and its years are over; replaced: the file in force is read; none in force: `file`. A month put away before the chain began is `notRead`. A month being archived is read from the table. A redacted row in a file made before the redaction: only its `meta` is compared, and the file's `sha256` stands for the rest.
- A database or a store out of reach ends the slice, and it is tried again; no alarm.

The regular run is a part of every tick, as `archiveSlice` is (`LIFECYCLE_PER_TICK`), after `archiveSlice`, with at most 3 s of it, and every fourth tick before it, so that neither starves the other; the workspace that is longest due first; no operations, since a tick works on one. Each week it checks the links and rows since the last good run; the whole chain every 90 days and when staff ask. A file whose rows were compared once needs only its `sha256` afterwards. With 5,000 workspaces and a tick each 30 s that is at most 12 s a week for each; while an operation works all parts share 5 s of a tick, and the step calculates that week too. Results go into `platform.audit_verifications (tenant_id, state, cursor, result, finished_at)`; the alert rule `audit_chain_broken` (critical) reads it, and `audit_chain_unverified` (warning) a workspace that had no run for 14 days or has been `notReady` as long. The staff procedure `audit.verify` (permission `audit.verify`) only creates the operation **[T12H]** and sees `seq` and reason, never a row.

On the deletion of a whole tenant the chain goes with the tables. Its audit files stay, each with its `sha256` on the platform.

## 11. Attack cases (K1)

Everything of `part-12.md` 5.2, T12I, in the words of today's functions, and: an erasure in A with a record, a field, `alsoRecords` or a type of B; a `redactions` row of A with a record id of B changes nothing in B; `redact_walk` refused to the client role and, in state B, to `erp_admin`; an anchor for another day (refused), a false one for today (an alarm, and the next day's is good); `privacy.download` of a colleague's export, and of one's own after losing the grant; an erased member's id asked for from B; `tenant_operation_request` with `delete`; a restore of A during an erasure of A, and of B during one of A (not held up).

## 12. Interfaces for other tracks

`redactLater`, `lockAgainstRestore`, `registerPersonEraser`, `registerMemberEraser`, `registerPersonCopies`, `PERSON_TABLES`, `@erp/server/privacy/restore`. TPREP1's `address-hash.ts` stays TPREP1's. An eraser runs inside the first change, after the record is locked, and takes no lock on a record, nor an advisory one. Screens: TUI03 (`part-59-screens-first-cut.md`), which also shows the preview's choices of section 5.
