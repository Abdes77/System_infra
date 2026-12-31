# Spec of track TUP2: own fields and their values

> Copy of `autobuild/specs/TUP2/SPEC.md` for this run. Lines that start with **Plan:** were added on 31 December 2026 with the plan, against `main` `ac70546eec`; where they differ from the text above them, they hold. No requirement was dropped.

Part 47 (`docs/design/part-47.md`, sections 3, 4, 6, 7, 9). A user adds a field to customers, orders or any record type they can read, and writes values on records. Nobody else ever sees field or value.

**Plan:** the branch is `claude/final-build-tup2-f`. TUP5 and TAS8 are in `main`; TUP1, TUP3, TUP4, TAS6, TAS11, T12I and TS6D are not.

Step ids are `TUP2S01` and so on; requirement ids `Q47.<n>`. Branch `claude/final-build-tup2`.
Needs: TUP5. Steps S01 and S02 are pure and can start before TUP5 is in `main` (`--early`); S03 needs TUP5's feature keys and limits. It does not need TUP1. Migrations `4720`, `4721` (tenant); 4720 to 4729 are this track's. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## What the owner wants (`docs/REQUIREMENTS.md` section 21, the lines that bind this track)

"An ordinary user can change their own app to display information in the order that is most relevant and remove what is not relevant to
them, change their own navigation, they can add fields if they want but only them will see them." A personal change never changes what a
colleague sees, and can only show less or arrange differently what the user's roles already allow; it never widens access.

## Where the track starts

- Section 21: "A personal field and its values are visible to that user alone, and to nobody else in the tenant through lists, exports, reports, search, automations, webhooks, the API, the assistant or
  the audit log as the tenant's admins see it. Default: only the tenant's full export and deletion, and recorded staff access (section 9), reach them; a user who loses access to a record loses their personal
  fields on it."
- `RecordStore.getMany(typeId, ids)` (`packages/records/src/store/get.ts`): the records of at most 200 ids the caller may read now; `[]` for a type they cannot read. It is the re-check `CLAUDE.md`
  demands for data beside the record tables. The request's store is `ctx.store`; a job's comes from `recipientAccess`.
- `normalizeValue(field: FieldDef, input: unknown): NormalizeResult` (`packages/records/src/model/values.ts`) checks and normalises one value by type; `FIELD_TYPES` in `packages/records/src/contract.ts`.
- `validateValues` refuses ids that are not of the type (`unknown_field`), so an own field can enter neither `records.update` nor an import. That stays.
- Ways out of record data today, all through the ordinary store or the record tables, none of which names another table: `procedures/records.ts`, `csv.ts`, `search.ts`, `device.ts`, `print.ts`; `jobs/reports-export.ts`,
  `reports/`, `print/`, `feed/filter.ts`, `workflows/`, `ai/`, `comments/`, `imports/`, `records/src/store/history.ts`, `audit-detail.ts`; outbox events carry `{ typeId, id, version }` only.
- Records are deleted by a mark; `getMany` no longer answers them. There is no undelete of one record.
  - **Plan:** a restore deletes again the records deleted since its point (`packages/server-admin/src/restore/deleted.ts`, `keepDeleted`), also by that mark.
- T12I (`docs/design/part-12.md` 2.33) erases a person who is a **record** by redacting the record's fields (`privacy.eraseRecord`; the record can stay) and exports a person (`privacy.exportPerson`); both are run by an admin of the tenant.
- From TUP5: `personalCaller`, `PersonalUser`, `ownRows`, `makers.ts`, `markPersonal`, `PERSONAL_PARTS`, limits, the sweep, the check that only `packages/records/src/personal/` and `packages/server/src/personal/` name the tables.

## Rules that hold for every step

- **Whose rows**: the user is the session's (`personalCaller(ctx, 'read' | 'change', part)` of TUP5, first line of every handler). It returns a `PersonalUser`, a branded id; every
  function that reads or writes a personal table takes only that type, every `where` comes from `ownRows` and every insert's owner from `ownColumns` (the exceptions stand by name in design section 4). No input
  names a user unless this spec says so. A thing of somebody else answers exactly like a thing that does not exist.
  - **Plan:** `markPersonal(tx, who, 'fields', on)` is the first write of every change of this part (orders 339, 539, 970).
- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate,
  apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- **What a change leaves behind** (design D11): action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`, event
  topic `personal.changed` with payload `{ userId }` and `feed: { subject: 'personal', userId }`. No record, type, field, page, label or
  value in the audit row, the event, a log line or an error.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES`
  (`packages/db/src/tenant-tables.ts`, restore kind `restore`, for `personal_page_shares` `keep`), a Drizzle definition, a row factory (`packages/db/test/tenant-rows.ts`),
  its line in `client-role.extras.json`; once TS6D is in `main` also its entry in `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`): `personal_values` as
  `append` by `updated_at` (it can pass the 50,000 rows a `whole` table may have), the others `whole`. It has the one policy of `protect` and no other. Migrations are additive and use this track's numbers only.
- **Closed is not silent**: a delete selects its keys `for update`, deletes exactly those keys, throws when the number differs, and repeats until nothing is read; so a write in between neither survives nor raises a false alarm.
  The counts do not find a wrong user (0 = 0): the attack rows do.
- `config` of `config.resolved`, `permissionsVersion`, `configVersion` and `accessDigest` never change by a personal change. No code that
  decides access imports personal code.
- No procedure of this part is `publicApi`. Each names its feature key. Every procedure gets its rows in the matrix, in this track's own file
  `packages/server/test/personal/rows/<track id>.ts` (`matrix.test.ts` and `canary.test.ts` load the folder and are not edited), and, when TAS8 is in `main`, its row in `packages/server/src/assistant/rules/personal.ts`.
- Jobs: `defineJob`, `defineSchedule`; a job may be killed at any point and may run twice.
- Built-in text comes from the catalog. A list several tracks add to gets one line, in the order of the key.
- No code is copied from the projects `CLAUDE.md` forbids; no package is added.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
  - **Plan:** a builder report carries `Verify: shared run of <group>, not run yet`. Two steps share one whole run on the last commit that holds them (orders 1031, 1123, 1214); its proof is `autobuild/reports/<group>.verify.md`, which the last gate of the next step demands (`tup2-checks.mjs whole`). No step counts as verified before that.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q47.201 What an own field is.** `packages/records/src/model/personal-field.ts` (pure; contract and runtime may import `@erp/records/model`, not the store): `PERSONAL_FIELD_TYPES` = `text`, `longText`, `number`, `money`, `date`, `dateTime`, `boolean`, `choice`, `multiChoice`, `email`, `phone`,
  `url`. `toFieldDef(field)` makes the `FieldDef` that `normalizeValue` takes: never required, indexed, unique, computed or with a column. Label 1 to 80 characters, one language (the user's own words); at most
  50 options with ids of ours. The type of a field never changes. At most 30 a record type, 100 a user.
  - **Plan:** `normalizeValue` lets a NUL and half a surrogate pair through, which `jsonb` refuses, so `normalizePersonalValue` judges the text too, by the one rule of `packages/server/src/storable-text.ts`, which moves to `@erp/records/model`.
- **Q47.202 Tables.** `tenant.personal_fields` (4720): `(tenant_id, id)`, `user_id`, `type_id`, `label`, `field_type`, `options`, `position`, `removed_at` null, `command_id`, `created_at`; unique `(tenant_id, user_id, command_id)`; index
  `(tenant_id, user_id, type_id)`. `tenant.personal_values` (4721): `(tenant_id, type_id, record_id, user_id)`, `data` jsonb (field id → value), `lost_since` null, `updated_at`; index `(tenant_id, user_id, type_id, record_id)`.
  - **Plan:** neither table has a column `version` (a restore would renumber it). `MOVE_POLICIES` does not exist yet. A removed field is a row for 30 days, so a user has at most 200 field rows in all (`PERSONAL_LIMITS.fieldsKept`): else making and removing in a loop fills the database.
- **Q47.203 The store of own values.** `createPersonalValues({ db, store, who, actor, limits })` in `packages/records/src/personal/values.ts`; `who` is a `PersonalUser`. Beside it only `person.ts` (Q47.210) names the table. `get(typeId, recordIds)`: `store.getMany` first,
  then the rows of what it answered, then only fields that exist and are not removed. A type that is not in the schema (`getMany` throws `NotFoundError`) is answered like one the caller cannot read. `set(typeId, recordId, values)`: `store.getMany` first, in the same request; not answered: `NOT_FOUND`, the same as for an id that does not
  exist; then each value through `normalizeValue`; `null` removes one; one upsert with the row locked; a row without values is deleted. At most 16 kB a record and 20,000 records a user.
  - **Plan:** the answer of `get` names only records with at least one shown value, so out of reach, absent and "nothing written" are the same.
  - **Plan:** an id in `set` that is no live own field of the caller is refused as `{ path: 'values', code: 'unknown_field' }` without the id; `values.<id>` stands only in issues of the caller's own fields. `set` asks `getMany` once more right after its commit, with the access loaded anew; is the record out of reach by then, what it wrote is taken back (what was there before is put back, but not a row that `set` had emptied: TUP2S03's review) and the answer is the same `NOT_FOUND`.
  - **Plan:** `set` and an erasure by record take one transaction lock of (tenant, type, record), `set` shared, the erasure exclusive, behind the user's row and before the rows of values. After an erasure a row may remain only when its `set` began its write after the erasure had committed.
  - **Plan:** "answered the same" means status, body and number of statements for the five kinds of well-formed ids of one readable type (deleted, hidden by a condition, another tenant's, never there, of another type); for an unreadable or unknown type and malformed ids status and body.
- **Q47.204 Procedures**, feature `personal.fields`, `packages/api-contract/src/contract/personal/fields.ts`: `personal.fields.list({ typeId?, removed? })`, `.create({ typeId, label, type, options?, commandId })` (the type must be readable; else
  as unknown), `.update({ id, label?, options?, position? })`, `.remove({ id })`, `.restore({ id })` (30 days); `personal.values.get({ typeId, recordIds })`, `personal.values.set({ typeId, recordId, values })`. A `commandId` again answers
  the first field. An option that is taken away leaves its values unshown. `list` also answers fields whose type the user cannot read now or that was removed, with `typeId` and `usable: false` and no name of the type, so that their owner can remove them; they count against the limit until then and are not in `config.resolved`.
  - **Plan:** `personal.values.get` is `never` for the assistant, `values.set` and `fields.create`, `update`, `restore` are `write`, `fields.remove` is `always`, `fields.list` is `read`; `packages/server/src/assistant/rules/personal.ts` does not exist yet and is made here or by TUP1 or TUP3, whoever is first. `personalSchema.fields.options` has the workspace's option form with a language map; nothing fills it yet, and it becomes `{ id, label: string }`.
- **Q47.205 The part `fields`** of `PERSONAL_PARTS`: `load` answers `personal.fields` for types the user can read now; `forget`; `sweep`: values in batches of 200 against the member's present store, read before anything is written, `lost_since` set or cleared, deleted when 30
  days old and still out of reach on a second look. A type missing from a published configuration that was read without error counts as out of reach; an error never does; fields removed 30 days ago deleted with their values. Batches, audit rows and counts as TUP5's Q47.9 says.
  - **Plan:** the part stands in `packages/server/src/personal/parts/fields.ts`, its statements in `packages/server/src/personal/fields.ts`, its sweep in `fields-sweep.ts`. A run of the sweep starts nothing new after 12 s and is cut at 20 s, not 60 s (TUP5S07); a part whose time ran out before it wrote anything answers the new form `{ time: true }`, because `again` is for a part that wrote and "finished" would be untrue. A user whose time ran out in a run that finished nobody is moved behind those who wait (`swept_at` is the place in the walk), so that they block nobody; this changes TUP5's sweep.ts.
  - **Plan:** the second look uses an access asked anew right before the deletions, with caches of its own; no answer, an error or an unpublished configuration: nothing is deleted.
  - **Plan:** what a restore brings back for a record it deletes again is the sweep's: `getMany` does not answer the record, so the value is out of reach at the next run and goes 30 days after that. Nobody can read it meanwhile. No hook in the swap: it would be one more statement over every user, for rows nobody sees. `docs/THREAT_MODEL.md` says "30 days after the member left", which is wrong, and TUP2S10 corrects it.
- **Q47.206 `isPersonalField(ctx, fieldId)`** in `packages/server/src/personal/fields.ts`: true only for the caller's own.
- **Q47.210 Own values about a person who is a record.** Beside `forget`, exported for T12I from `packages/records/src/personal/person.ts`: `erasePersonalOnRecord(tenantId, typeId, recordId)` deletes **every** user's own values on that record now, without a re-check of anybody's access, by the rule "closed is not silent"; `personalOnRecord(tenantId, typeId, recordId)` lists them (user, label, value) for the export of a person, **on the staff side only**, through the staff procedure `personalData.export({ tenantId, typeId, recordId } | { tenantId, userId })` of the admin API (`packages/server-admin/src/procedures/personal-data.ts`, its contract in `api-contract-admin`; the staff right of `tenants.export`), which writes its row in the staff log
  and the tenant's staff-access log **whether or not** there was anything. With `userId` it gives a member's own fields, values, pages and layout, for a member who asks. An admin of the tenant is not told whether there were any: the result of
  `privacy.eraseRecord` does not count them, and the admin's own person export carries one fixed sentence, the same in every case, that members' own notes are given by the provider on request; the export of a member (`exportPerson { userId }`) carries it too. The erasure's audit row and event are those of the sweep (`did: 'forget'`, no user).
  - **Plan:** `personalOnRecord` takes the opened `TenantDb` in place of the tenant id, because a staff request opens a tenant through `staffTenantDb` alone. `erasePersonalOnRecordIn(tx, { typeId, recordId })` is added for the list of erasures that is run again after a restore. `personalBatch` lives in `@erp/server`, so `person.ts` holds the same form itself and a case compares the two. The staff right is `tenants.write`, the one of `tenants.export`; the tenant's row is `staff_access.export`. The procedure is the third named exception to "no staff answer holds record data" (`packages/server-admin/test/overrides/no-record-data.test.ts`). `exportUser` gets its one importer, `packages/server/src/personal/export.ts`, and each part an optional `export`.
  - **Plan:** `personalOnRecord` and `personalData.export` answer in pages (`cursor` in, `next` out; at most 500 rows and 1 MB of JSON a page, at least one row): one member can hold 20,000 records of 16 KB. The tenant's row is written on every page and is the same on each; several rows can mean several pages, which docs/THREAT_MODEL.md says.
- **Q47.211 Joining T12I.** T12I's `privacy.eraseRecord` calls `erasePersonalOnRecord`, `privacy.eraseMember` calls `forgetPersonal`, and the admin's exports carry the sentence. Whichever of TUP2 and T12I lands second does it, with a case for each: a customer erased by an admin while a colleague holds a note on them. If T12I is not in `main` when this track
  closes, its last step adds these three lines to `autobuild/specs/T12I/SPEC.md` (Q12.109, Q12.110, Q12.111).
  - **Plan:** T12I is not in `main`, so TUP2S10 adds the three lines; it is the named exception to `autobuild/RULES.md`, which keeps steps out of `autobuild/specs/`.
- **Q47.207 The canary.** `packages/server/test/personal/canary.test.ts`: a user with own fields of every type and values that hold marks found nowhere else, on records colleagues also read. Then every way out is run and its whole answer
  searched, by a colleague of the same role, an admin with every grant, another tenant and an API key where it exists: list, get, labels, totals, history, search, CSV, report export, print and PDF, change feed,
  outbox rows, audit list, comments and notices, device copy, record export for import, workflow (as the owner too), script, reporting copy, AI chat's context and tools, `config.resolved`, error reports and logs. Also no row hidden by Q47.14 in the audit list or its export, whatever filter is asked, after changes by the user, by the sweep and by an erasure. The case "changed by the assistant" (the admin's list after TAS6 set a value) is added by whichever of TAS6 and TUP2 lands second. At least 20 ways; the list is held against the router, so that a new
  procedure that answers records without a line in the test fails. The owner's own exports hold nothing either.
  - **Plan:** TAS6 is not in `main`: the case "changed by the assistant" is TAS6's, unless it lands before TUP2S07.
- **Q47.208 In the full export.** `exportTenant` contains both tables, `purge_tenant` empties them, a restore brings them back: one case each, so that the owner's default is a tested fact. A restore of a company rewinds its members' own values too and can bring back what `forgetPersonal` erased: T12I's list of erasures is run again after a
  restore (its hook in `packages/server-admin/src/restore/replay.ts`).
  - **Plan:** the export is made by staff and goes to the customer by named columns since `main` 67c333883b (`export-columns.ts`). Both tables are named there with every column; whose field it is, `user_id` says, which stands beside name and address in the archive's own member rows. `personal_users`, the audit rows the log hides and the events `personal.*` stay out, and the personal rows of `change_log` are cut too (the same two lines as TUP3). `EXPORT_RULE` stays 1: it rises when something is taken out of the archive, and `main` never wrote a personal row of the feed with a user. If a procedure of `main` does so before this track lands, while the archive has no cut of `change_log`, it becomes 2 (TUP2S02 and TUP2S09 look). A default, not the owner's answer (C47-4 stays open).
- **Q47.209 For the client.** `usePersonalValues(typeId, recordIds)` in `packages/runtime/src/personal/values.ts`: no request unless `personal.fields` has a field of that type; batches of 200; kept in memory only, never in the device copy.
  - **Plan:** the key is `['personal', tenantId, 'values', …]`; the device copy stores only keys that start with `records`, `me` and `config`. The names of own fields are in the answer of `config.resolved`, which that copy holds for the user who is signed in, as TUP5 left it; values are not.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KUP2 nothing leaks | 0 marks found, at least 20 ways out, 4 kinds of caller | `pnpm test packages/server/test/personal/canary.test.ts` |
| KUP6 scale | 5,000 tenants, 5,000,000 rows: the statement of `values.get` for 200 records p95 ≤ 15 ms, index scans only | `node tools/kpi/personal.mjs --only KUP6 --gate` |
| KUP7 the sweep, second half | access lost and returned, killed at each point, twice: 0 values deleted that a sweep of the last 30 days found in reach; 0 left over; a removed type and an emptied access included; one user with the full 20,000 records done within one run (**Plan:** of 12 s, not 60 s; the records have 30 fields and 3 to 5 KB each) | `… --only KUP7 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `personal.fields` on, a user can have fields of their own by asking the assistant (TAS6); they are drawn with TUP6. Nobody else learns that they exist. The company's full export contains them, and the text beside "new field of my own" will say so.

## Independent review

Reads: every line that names the two tables, `person.ts` first; the order "re-check, then read"; that the canary's list of ways out is complete; attack cases 2, 3, 6, 12, 13, 15 of design section 9. It is a change to permissions (`docs/REQUIREMENTS.md` section 12): Fable, high, before the merge
(`autobuild/COORDINATION.md` section 13, point 1); if the account has no Fable left, Opus at high and a line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

`docs/contracts/records.md`: **Plan:** a new clause 6.18 at the end of section 6 (6.17 is `setRecordOwner` by now): own values are kept beside the record tables, answered after `getMany`, unknown to every method of 6.1 to 6.17. No existing clause changes. Reason in `docs/DECISIONS.md`.

## Owns

`packages/records/src/personal/`, `packages/server/src/personal/fields.ts`, `packages/server/test/personal/canary.test.ts`, `packages/records/src/model/personal-field.ts`, `packages/server-admin/src/procedures/personal-data.ts` with its contract, `packages/server/src/procedures/personal/fields.ts`, `packages/api-contract/src/contract/personal/fields.ts`, `packages/runtime/src/personal/values.ts`.

## Out of scope

Showing own fields in lists and records (TUP6). Sharing an own field (never, D8). Sorting, filtering, totals, search or export by own fields (D9). Fields that point to records, people or files. The assistant reading own values (D12).

## Decisions taken by default

- Values are not in the audit log, not even for the user; the user's undo is to write the old value again.
- Out of reach hides at once, 30 days later deletes (D10).
- The label is one text, not a language map: only its author reads it.

## Screens for later

"Add a field only I see" on a record type, with a plain line about the company's full export; the list of own fields, order, options, remove, put back; entering a value on a record. Rows in `autobuild/UI_DEFERRED.md`, "Part 47".
**Plan:** the row of TUP2 stands in `autobuild/UI_DEFERRED.md` already, and `autobuild/RULES.md` rule 16 allows no new ones: these screens are TUP6's. New here, for whoever plans a staff page: `personalData.export` has none.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TUP2S01 | Types, labels, options | build | `PERSONAL_FIELD_TYPES`, `toFieldDef` | sonnet, medium | opus, high | Q47.201 |
| TUP2S02 | Values by type | build | normalising through `normalizeValue`, one case per type | sonnet, medium | opus, high | Q47.201 |
| TUP2S03 | Input and answer shapes | build | contract files, limits | sonnet, medium | opus, high | Q47.204 |
| TUP2S04 | Tables | build | 4720, 4721 | opus, high | opus, high | Q47.202 |
| TUP2S05 | The store of own values | build | `createPersonalValues` | opus, high | opus, high | Q47.203 |
| TUP2S06 | Procedures and part | build | fields, values, `load`, `forget`; matrix rows | opus, high | opus, high | Q47.204 to Q47.206 |
| TUP2S07 | The sweep; a person who is a record | build | lost, returned, removed; `person.ts`, the staff procedure; KUP7 | opus, high | opus, high | Q47.205, Q47.210, Q47.211 |
| TUP2S08 | The canary; full export | test | KUP2, Q47.208 | opus, high | opus, high | Q47.207, Q47.208 |
| TUP2S09 | Client hook; scale | build | `usePersonalValues`, KUP6 | sonnet, medium | opus, high | Q47.209, KPIs |
| TUP2S10 | Independent review, hardening, acceptance | accept | findings repaired with a case each; documents | opus, high | fable, high (arranged by the chain session) | all |

**Plan:** the steps as planned, `autobuild/plan.json` and `autobuild/steps/TUP2S01.md` to `TUP2S10.md`, replace this outline:

| Step | Title | Covers | Whole run |
| --- | --- | --- | --- |
| TUP2S01 | What an own field is, and its values by type | Q47.201 | TUP2S02 |
| TUP2S02 | The two tables with every list they enter | Q47.202, Q47.208 | TUP2S02 |
| TUP2S03 | The store of own fields and own values | Q47.203, Q47.204, Q47.206 | TUP2S04 |
| TUP2S04 | Procedures, the part, the matrix, the assistant's rows | Q47.204, Q47.205, Q47.206 | TUP2S04 |
| TUP2S05 | The sweep, KUP7's second half | Q47.205 | TUP2S06 |
| TUP2S06 | A person who is a record, one person's export | Q47.210 | TUP2S06 |
| TUP2S07 | The canary, export, deletion and restore | Q47.207, Q47.208 | TUP2S08 |
| TUP2S08 | The client's hook, KUP6 | Q47.209 | TUP2S08 |
| TUP2S09 | Hardening and the independent review | all | TUP2S10 |
| TUP2S10 | Acceptance, documents, T12I's three lines | Q47.211 | TUP2S10 |
