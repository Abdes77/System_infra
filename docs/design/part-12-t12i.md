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
  audit_id uuid not null, audit_at timestamptz not null, meta_hash bytea not null,
  detail_hash bytea not null, salt bytea, prev_hash bytea not null, hash bytea not null,
  late boolean not null default false, chained_at timestamptz not null default now(),
  primary key (tenant_id, seq))
  unique index audit_chain_entry_idx (tenant_id, audit_id) where kind = 'entry'
  index audit_chain_audit_idx (tenant_id, audit_id, seq)
tenant.audit_chain_state (tenant_id primary key, after_id uuid, look_after_id uuid, looked_at timestamptz,
  updated_at timestamptz)
tenant.audit_redactions (tenant_id, audit_id uuid, redaction_id uuid, at timestamptz default now(),
  primary key (tenant_id, audit_id, redaction_id))
```

Rights: `audit_chain` insert and select for the client role, select for the staff role; nobody updates or deletes. `audit_chain_state` select, insert, update for the client role. `audit_redactions` **select only** for both: only the redaction function writes it, so an app role cannot claim a redaction that never was.

**What is hashed.** `audit_rows_text`: a select of `packages/db/src/logs.ts` that gives for each row the text of each column, made by PostgreSQL: the time as UTC with six digits, `detail::text` of the `jsonb` (its key order and numbers are the database's own and stable). `metaHash` = SHA-256 over the length-prefixed texts of id, at, actor_user_id, actor_staff_id, action, object_kind, object_id, request_id (null has its own mark, so `null` and `''` differ). `detailHash` = SHA-256(salt ‖ detail text). `hash` = SHA-256(prev ‖ seq as 8 bytes ‖ kind ‖ audit_id ‖ meta ‖ detail); the first `prev` is 32 zero bytes. The salt is 32 random bytes and no part of `hash`, so it can go without breaking the chain. Archive lines are `to_jsonb(row)`; the text of their `at` and `detail` is made by PostgreSQL again from the line (`jsonb_populate_record`), never by JavaScript.

**Extending.** Job `audit.chain.extend`, hourly for each tenant, `mayWait`, feature `core`, account `records`, queue `bulk`. It first reads whether there is anything new and ends without a write when not. Otherwise, in one transaction: lock `audit_chain_state` for update (two runs at once: the second waits, then finds nothing), rows with an id after `after_id` and before `uuid7Floor(now - 60 s)` in id order, 5,000 at a time, `again` while there are more; then redaction entries for rows of `audit_redactions` without one.

**Late rows.** An audit id is made before the commit, so a row can appear behind `after_id`. Each run looks at the last 48 hours of ids again. Once a week (`look_after_id`, `looked_at`) the job walks over every audit row in both tables in id order and chains what is missing with `late = true`; ids that are no version 7 (made in SQL) are found here too.

**The write path.** `commitChange` writes an audit row, which the next run would chain, for ever. `packages/db/src/audit-chain-write.ts` has one function, `extendAuditChain(db)`, on the package's internal write transaction like the outbox's (`runOutboxTransaction`). It can write these two tables and no other. It is an exception to "writes only through `commitChange`", named in `docs/contracts/tenancy.md` section 5 with its reason and its own review.

**Anchors** (`platform/1240_audit_chain.sql`): `platform.audit_anchors (tenant_id, day, seq, hash, at)`, key (tenant_id, day), no update or delete for any app role, no foreign key, so it outlives the tenant by the years its audit log is kept. Daily job `audit.chain.anchor` calls `platform_api.audit_anchor_put(tenant, day, seq, hash)` on the client role: only for the day it is now in UTC, only a `seq` not below the last anchor's, `on conflict do nothing`. **[T12H]** `erp_ops` may call six platform functions; this one is not among them and need not be.

**Redaction entries.** The redaction function (section 3) deletes the salt of the row's entry (and of earlier redaction entries of that row) in the same statement that empties the detail. The next run adds an entry of kind `redaction` with a new salt and the hash of the detail as it is now.

**What the chain proves, and what not.** It finds every change, removal or reordering of a chained row, and a rewritten chain from the last daily anchor back. It does not find what somebody with the owner's rights on the database changes between two anchors and carries through the whole chain, nor a row removed in its first hour. The texts for staff and the documents say this.

## 3. The list of redactions

`tenant/1241_privacy.sql`:

```
tenant.redactions (tenant_id, id uuid, for_id uuid not null, type_id text not null, record_id uuid not null,
  field_ids text[] not null, state text not null default 'pending' check (state in ('pending','done')),
  at timestamptz not null default now(), done_at timestamptz, primary key (tenant_id, id))
  unique (tenant_id, for_id, type_id, record_id); index (tenant_id, state, id); index (tenant_id, type_id, record_id)
```

Kind `keep`, ids only. `redactLater(tx, { forId, typeId, id, fieldIds })` in `packages/server/src/privacy/redactions.ts` upserts one row for each `forId`, type and record with the union of the fields and sets it pending. This is A12-54-2 word for word; TSAL0, TPREP1 and TWRK1 take it from here. `type_id` `'$audit'` names one audit row (`record_id` = its id) and `field_ids` keys of a closed list: `invitation.cancel: email`; `email_sender.*: address`; kind `file`: `name`; offline devices: `label`. No other key can be given.

**The function** `tenant_fn.redact_pending(p_tenant_id uuid, p_redaction_id uuid, p_limit int) returns integer` (`tenant/1242_redact_pending.sql`): security definer, `search_path = pg_catalog, tenant, pg_temp`, executable by the staff role of the database alone. It takes no type, record or field from its caller: it reads them from the pending row, which it locks `for update`. So nothing can be redacted that is not on the list, and the list is data an admin can read. In at most `p_limit` rows it replaces each value of the named fields in `record_versions.changes` and in `detail.changes` of both audit tables (`object_kind = 'record'`, that record) by `[{"$erased":true},{"$erased":true}]`, keeps the keys (`changedSince` reads them), changes both audit tables in the same way (the log switch compares twins), writes `audit_redactions`, deletes the salts, and answers how many rows it changed; at 0 it marks the row done. It works for a record that is deleted or gone and for a field the schema no longer knows.

**The operation** `redact` (lifecycle runner `packages/server-admin/src/lifecycle/redact.ts` **[T12H]**): pending rows one after the other, each slice in one transaction through `commitChange`: first the shared restore lock (not granted: stop until the next tick), then the function. When no row is pending it writes the event `privacy.redacted`. The client role asks for it with `platform_api.tenant_operation_request(tenant, 'redact', user)`, which refuses every other kind; `requested_by` stays null (it is a staff id) and `reason` is `tenant:<user id>`.

**Until it is done** the history of a record would still show what was erased, for minutes. So `store.history` answers the erased mark for the fields of a pending row: one indexed read.

**The lock with a restore.** `packages/server/src/privacy/restore-lock.ts`, `lockAgainstRestore(tx)`: `pg_try_advisory_xact_lock_shared(hashtextextended('erp.restore:' || tenant, 0))` before the first row lock of the transaction; refused: `restore_running`. The swap takes the same key exclusively at place 3, which `restore/swap.ts` keeps free for it, directly after its run's own lock. Two conditions of the keeper (board order 313): the eraser tries before its first row lock, and an undo goes through the same swap.

**The hooks** (registered where the server starts a restore, `packages/server-admin/src/restore/privacy.ts`), in this order inside the swap:

1. `privacy.erasures`: for each erasure of a record or member that is not `failed`, each record on the list with that `for_id` is emptied again (section 4, fields of the row), and T12I's own places whose tables go back with a restore are emptied again (`places` marked `restore`). It calls no registered eraser of another module: each has its own hook.
2. `privacy.redactions`: every row pending, through `tenant_fn.redactions_reopen(p_tenant_id)`.

Both names stand in `REPLAY_REQUIRED` (`erasures`, `redactions`): without its hook every restore is refused, so tables and hooks are one step. `tenant.restore.applied` is heard by job `privacy.after-restore`: each erasure is run again from its second part (section 5), which finds copies the restore brought back and were not on the list, and the redaction is asked for. `registerRestoreExcludedUsers` names the erased members who are no members again.

## 4. Emptying a record

`packages/records/src/store/erase.ts`, exported as `@erp/records/erase`, and a check lets only `packages/server/src/privacy`, `packages/server-admin/src/restore/privacy.ts` and tests import it:

`eraseRecordValues(tx, schema, { typeId, id, fieldIds, actor })` → `{ found, erased: fieldIds, refused?: 'posted_document' }`

It takes no policy: whether this user may erase this record is asked by the procedure before. It holds the row `for update`, also when the record is deleted; empties the fields in every place of the row (column, `data`, `data_long`, a typed table's columns and `extra`), required fields and read-only ones included; computes stored fields again with the store's own `computeStored`; removes the entries of the search, the record index and the unique keys; lets go of the files of attachment fields; raises the version; writes one history row and one audit row whose `changes` hold the erased mark and **never the old value**; sends `record.updated`. A record already empty is left untouched. A value the type's formula would fill again from the erased ones is empty too; one that reads other records is calculated as always. A posted or reversed document and its lines are refused; the database's own guards stand behind that.

An empty required field is a state the store does not make today. Reading shows it empty; the next save of the record asks for it, as for a field that became required later.

## 5. Erasing a person who is a record

**What is proposed.** Of the subject's type: fields tagged `personal` (effective tags), and every field of type text, long text, e-mail, phone, address and attachment that is not computed or numbered. Numbers, dates, choices and relations only with the tag. The admin may add and take away; an e-mail or phone field cannot be taken away.

**Who may.** Grant `manageMembers`, a fresh sign-in, feature `privacy.requests`, and the right to update this record. A field to be emptied that this admin may not write: refused with `fields_locked` and the number of such fields, never skipped in silence.

**The first change**, in one transaction: `lockAgainstRestore`; the record `for update`; its e-mails and phones collected; `registerSites()` and `eraseSitePerson(tx, typeId, id)` (board order 1395: before the record is emptied; on `entries_moved` the whole change again, three times, then `CONFLICT`); the registered erasers in their order (`runPersonErasers`); `eraseRecordValues`; `redactLater` for the record and for the audit rows of its files; the row of `tenant.erasures`; the event `privacy.erasure.requested`. `markStagingStale(tx)` once. From here the person's own record is empty and the admin has an answer.

**The second part**, job `on.privacy.erasure.requested`, in slices, each slice one `commitChange(ctx.db, ...)` that begins with the lock, progress in `tenant.erasures.progress`:

| Slice | Does |
| --- | --- |
| `twins` | Leads merged into the subject (`merged_into`) and the records the admin named besides (`alsoRecords`) each become an erasure with `parent_id` and go through the same change, one record in one change |
| `copies` | Records that point at the subject, as the modules declare them: `registerPersonCopies({ key, types(db) })` answers, from the module's own binding, type, relation field and fields. The inbox declares conversation and message (the message through its conversation), the schedule its booking. Every other record that points at the subject: a field whose whole value equals an erased e-mail, phone or name is emptied; its free text is emptied only when the admin chose that type in the preview |
| `places` | T12I's own places (section 6), 500 rows at a time |
| `again` | After the commit: `eraseSitePerson` once more; the keyed places searched by e-mail **and** phone (1457); the record and its copies looked at once more, since a job that waited may have written |
| `files` | The bytes in the object store, outside any transaction, then their rows |
| `redact` | Asks for the operation; state `redacting` |

`on.privacy.redacted` sets an erasure `done` when nothing with its `for_id` is pending and every child is done, and empties `search_keys` in the same change. A daily job takes up what has not moved for an hour and looks again once after 24 hours.

**What stays in plain text, and how long.** `tenant.erasures.search_keys` holds the e-mails and phones only until the look after 24 hours; keyed hashes (`privacy/address-hash.ts`, TPREP1's) stay until no restore point can be older than the erasure, and the daily job then removes them.

**What is never touched**, and is said in the answer as a code with a number: posted invoices and their files, payments, VAT checks (bookkeeping law; Bokföringslagen 7 kap. 2 §: to the end of the seventh year after the year); audit months already in archive files; backups; what other systems got (calendar, mail provider, webhooks): GDPR article 19 makes telling them the company's duty, and the answer lists which kinds there were. The hash in `email_suppressions` stays, since without it mail would go to the person again.

**When a record is removed for good.** Nothing does that today (`record.deleted` is the bin), and T12I does not build it: an erasure leaves an empty record. Board order 1482 therefore stays a condition on whoever builds such a removal; the line goes into `docs/HOWTO.md`.

**TWS3.** Its `eraseSitePerson` will call `forgetVisitorsOf` by itself (TWS3S11). T12I calls `eraseSitePerson` alone and never `forgetVisitorsOf` or `siteVisitors.forget`, so nothing is done twice. The order of locks with visitors is checked when both are in `main`.

## 6. The list of places

`packages/db/src/person-tables.ts`: `PERSON_TABLES: Record<table, { subject: Rule; member: Rule }>`, a `Rule` being one of `none` (no person), `ids` (only an id that names nobody afterwards), `follows` (made from the record), `expires:<days>`, `law`, `place:<key>` (T12I empties it) or `module:<key>` (a registered eraser or `eraseSitePerson`). A test fails when a table has no entry; the second, in packages/server, when a key has no place or eraser. Data outside tenant tables (sign-in, platform tables, object store, job queue) has a second list in the same file, `PERSON_ELSEWHERE`, with the same rules.

Places for a subject (`packages/server/src/privacy/places/`): **files** (`file_objects.name`, bytes at once, not after 30 days); **comments** (body and mentions of comments on the record); **prints** (`print_outputs.vars`, `error`, the file); **inbox** (`inbox_identities`, `inbox_identity_keys`, `inbox_widget_sessions`, `inbox_lead_assessments`, `inbox_messages.payload`, `inbox_threads.external_thread_id`; external ids of messages stay 30 days, so that a repeated delivery is known and does not bring the person back, then the daily job empties them); **portal** (`portal_users` with codes and sessions, `portal_links`); **workflows** (`vars`, `input`, outputs, approval titles, script outputs and logs of runs on the record); **mail** (`email_messages.recipient`); **payments** (`forgetPayer`); **assistant** (`ai_messages`, `ai_proposals`, `ai_conversations.title` whose grounds or record name the subject; `shared_screens` with the record or an address of the person); **imports** (`intake_links.source_key`, staging, finished `import_chunks`); **notices** (`notifications.text`, `subject`); **calendar** (`schedule_holds` keys). **own notes**: `erasePersonalOnRecord` when TUP2 is in `main`.

## 7. Erasing a member

`privacy.eraseMember { userId }`: grant `manageMembers`, fresh sign-in, feature. Refused: oneself (`erase_self`), the last holder of `manageMembers` (`last_admin`), the person of `signin_policy.break_glass_user_id` (`break_glass`), and while an import schedule, an intake project or a waiting workflow run acts as this person (`runs_as_member`, with the numbers; the admin hands over or stops them). Somebody who left long ago can be erased; an id that never belonged to this workspace answers `NOT_FOUND`, like one that does not exist.

It takes the path of `members.remove` first (its functions, no second one), then in the same job as section 5: the registered member erasers; `forgetPersonal`; deletes the rows of the member's places (notifications and their settings, push, assistant settings, conversations, turns, files, proposals, voice recordings, shared screens and openings, SSO identities and codes, directory user and group rows, experiment units); empties names and labels (`offline_devices.label`, sender names that are the member's); `redactLater('$audit', ...)` for the audit rows with the member's address; writes `tenant.erased_users`. Own comments keep their text and lose their name (owner question 3). The sign-in account on the platform is not the company's to delete, and the answer says so. If the company's directory still sends this person, the next synchronisation makes them again: `directory_active` in the answer.

**"Erased person".** The id stays in records and logs. `listPeople({ ids })` and `userNames` (the two roots of every display) answer an erased id with `erased: true` and no name, before the fallback to the e-mail; the word comes from one key of the catalog. Searches never return it. Somebody invited again is a member and shown with the name again.

## 8. Exporting one person's data

`privacy.exportPerson` for a record or a member: a `bulk` job as the requesting admin, through that admin's own store, no `systemPolicy`. One JSON file (`format: 1`): the record with labels, its history, copies and linked records (at most 10,000 of a type, then `truncated`), and one section for each place of section 6 that has a collector; a place without one has a reason in code. What the admin may not see is left out, and the file and the answer say that something is missing, not what. Colleagues' own notes: the fixed sentence of `part-47.md` section 7. File kind `person_export`, 7 days, for the requester alone (`privacy.download`, a signed link each time, fresh sign-in, asked again whether the requester is still an admin), then the daily job removes it. An erasure of the same person removes finished exports of that person.

GDPR article 15 asks for a copy, article 20 for a machine-readable one: this file is both. Article 12(3) gives one month: `privacy.requests` shows each request with its age.

## 9. Retention

`retention.get` and `retention.lengthen`, feature `privacy.retention`, grant `manageMembers`, fresh sign-in to lengthen. `platform_api.retention_get(tenant)` answers what really counts: `workspace_end(tenant).keep_days` and the audit years. `platform_api.retention_lengthen(tenant, days, years, user)`, in the order of locks of `lifecycle.setRetention`: the tenant's row, then the upsert with the greater value (a tenant: at most 3,650 days and 30 years; a greater value staff set stays), then a waiting automatic deletion is moved, then `expires_at` of the registered files. `updated_by` is a staff id: it becomes nullable, `reason = 'tenant:<user id>'`. A lower value changes nothing and is no error. Shortening is asked of staff. It replaces nothing of `main`, but it reads functions of 5990 to 5999, so its number is above them (6006 or what the chain session names). These are platform values for a tenant that may be gone, so they are not in the settings registry.

## 10. Verification

Operation kind `audit_verify`, runner `lifecycle/audit-verify.ts` **[T12H]**, in slices with a cursor, in two walks: **links** (the chain by `seq`: each `hash`, each `prev`, each anchor) and **rows** (by audit id, both at once: entries against rows of the two tables, then of the archive files, whose `sha256` is checked first). Result `{ ok, checked, late, redacted, notRead, firstBad?: { seq, reason } }`, reasons `meta`, `detail`, `missing`, `link`, `anchor`, `file`.

Rules: an entry without a salt needs a later redaction entry, a row in `audit_redactions` and one in `redactions`, and then the last redaction entry's hash must fit; a row older than 48 hours without an entry is `missing`; a month whose file has expired (`removed_at`) counts as `notRead`, no fault; a month being archived is read from the table; a row in a file is compared with its file's own content, and if it was redacted after the copy only its `meta` is compared; a database out of reach ends the slice and is tried again.

The weekly run is an hourly part (`LIFECYCLE_HOURLY`) with its own cursor over the tenants and a limit of 20 s, not one operation for each tenant: only one operation is worked on in a tick. Results go into `platform.audit_verifications (tenant_id, state, cursor, result, finished_at)`; the alert rule `audit_chain_broken` (critical) reads it. The staff procedure `audit.verify` (permission `audit.verify`) only creates the operation **[T12H]** and sees `seq` and reason, never a row.

On the deletion of a whole tenant the chain goes with the tables. Its audit files stay, each with its `sha256` on the platform.

## 11. Attack cases (K1)

Everything of `part-12.md` 5.2, T12I, in the words of today's functions, and: an erasure in A with a record, a field, `alsoRecords` or a type of B; a `redactions` row of A with a record id of B changes nothing in B; `redact_pending` refused to the client role and, in state B, to `erp_admin`; an anchor for another day, a lower `seq`; `privacy.download` of a colleague's export, and of one's own after losing the grant; an erased member's id asked for from B; `tenant_operation_request` with `delete`; a restore of A during an erasure of A, and of B during one of A (not held up).

## 12. Interfaces for other tracks

`redactLater`, `lockAgainstRestore`, `registerPersonEraser`, `registerMemberEraser`, `registerPersonCopies`, `eraseHash`, `matchesHash`, `PERSON_TABLES`. An eraser runs inside the first change, after the record is locked, and takes no lock on a record, nor an advisory one. Screens: TUI03 (`part-59-screens-first-cut.md`), which also shows the preview's choices of section 5.
