# Spec of track TUP2: own fields and their values

Part 47 (`docs/design/part-47.md`, sections 3, 4, 6, 7, 9). A user adds a field to customers, orders or any record type they can read, and writes values on records. Nobody else ever sees field or value.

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
- T12I (`docs/design/part-12.md` 2.33) erases a person who is a **record** by redacting the record's fields (`privacy.eraseRecord`; the record can stay) and exports a person (`privacy.exportPerson`); both are run by an admin of the tenant.
- From TUP5: `personalCaller`, `PersonalUser`, `ownRows`, `makers.ts`, `markPersonal`, `PERSONAL_PARTS`, limits, the sweep, the check that only `packages/records/src/personal/` and `packages/server/src/personal/` name the tables.

## Rules that hold for every step

- **Whose rows**: the user is the session's (`personalCaller(ctx, 'read' | 'change', part)` of TUP5, first line of every handler). It returns a `PersonalUser`, a branded id; every
  function that reads or writes a personal table takes only that type, every `where` comes from `ownRows` and every insert's owner from `ownColumns` (the exceptions stand by name in design section 4). No input
  names a user unless this spec says so. A thing of somebody else answers exactly like a thing that does not exist.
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
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q47.201 What an own field is.** `packages/records/src/model/personal-field.ts` (pure; contract and runtime may import `@erp/records/model`, not the store): `PERSONAL_FIELD_TYPES` = `text`, `longText`, `number`, `money`, `date`, `dateTime`, `boolean`, `choice`, `multiChoice`, `email`, `phone`,
  `url`. `toFieldDef(field)` makes the `FieldDef` that `normalizeValue` takes: never required, indexed, unique, computed or with a column. Label 1 to 80 characters, one language (the user's own words); at most
  50 options with ids of ours. The type of a field never changes. At most 30 a record type, 100 a user.
- **Q47.202 Tables.** `tenant.personal_fields` (4720): `(tenant_id, id)`, `user_id`, `type_id`, `label`, `field_type`, `options`, `position`, `removed_at` null, `command_id`, `created_at`; unique `(tenant_id, user_id, command_id)`; index
  `(tenant_id, user_id, type_id)`. `tenant.personal_values` (4721): `(tenant_id, type_id, record_id, user_id)`, `data` jsonb (field id → value), `lost_since` null, `updated_at`; index `(tenant_id, user_id, type_id, record_id)`.
- **Q47.203 The store of own values.** `createPersonalValues({ db, store, who, actor, limits })` in `packages/records/src/personal/values.ts`; `who` is a `PersonalUser`. Beside it only `person.ts` (Q47.210) names the table. `get(typeId, recordIds)`: `store.getMany` first,
  then the rows of what it answered, then only fields that exist and are not removed. A type that is not in the schema (`getMany` throws `NotFoundError`) is answered like one the caller cannot read. `set(typeId, recordId, values)`: `store.getMany` first, in the same request; not answered: `NOT_FOUND`, the same as for an id that does not
  exist; then each value through `normalizeValue`; `null` removes one; one upsert with the row locked; a row without values is deleted. At most 16 kB a record and 20,000 records a user.
- **Q47.204 Procedures**, feature `personal.fields`, `packages/api-contract/src/contract/personal/fields.ts`: `personal.fields.list({ typeId?, removed? })`, `.create({ typeId, label, type, options?, commandId })` (the type must be readable; else
  as unknown), `.update({ id, label?, options?, position? })`, `.remove({ id })`, `.restore({ id })` (30 days); `personal.values.get({ typeId, recordIds })`, `personal.values.set({ typeId, recordId, values })`. A `commandId` again answers
  the first field. An option that is taken away leaves its values unshown. `list` also answers fields whose type the user cannot read now or that was removed, with `typeId` and `usable: false` and no name of the type, so that their owner can remove them; they count against the limit until then and are not in `config.resolved`.
- **Q47.205 The part `fields`** of `PERSONAL_PARTS`: `load` answers `personal.fields` for types the user can read now; `forget`; `sweep`: values in batches of 200 against the member's present store, read before anything is written, `lost_since` set or cleared, deleted when 30
  days old and still out of reach on a second look. A type missing from a published configuration that was read without error counts as out of reach; an error never does; fields removed 30 days ago deleted with their values. Batches, audit rows and counts as TUP5's Q47.9 says.
- **Q47.206 `isPersonalField(ctx, fieldId)`** in `packages/server/src/personal/fields.ts`: true only for the caller's own.
- **Q47.210 Own values about a person who is a record.** Beside `forget`, exported for T12I from `packages/records/src/personal/person.ts`: `erasePersonalOnRecord(tenantId, typeId, recordId)` deletes **every** user's own values on that record now, without a re-check of anybody's access, by the rule "closed is not silent"; `personalOnRecord(tenantId, typeId, recordId)` lists them (user, label, value) for the export of a person, **on the staff side only**, through the staff procedure `personalData.export({ tenantId, typeId, recordId } | { tenantId, userId })` of the admin API (`packages/server-admin/src/procedures/personal-data.ts`, its contract in `api-contract-admin`; the staff right of `tenants.export`), which writes its row in the staff log
  and the tenant's staff-access log **whether or not** there was anything. With `userId` it gives a member's own fields, values, pages and layout, for a member who asks. An admin of the tenant is not told whether there were any: the result of
  `privacy.eraseRecord` does not count them, and the admin's own person export carries one fixed sentence, the same in every case, that members' own notes are given by the provider on request; the export of a member (`exportPerson { userId }`) carries it too. The erasure's audit row and event are those of the sweep (`did: 'forget'`, no user).
- **Q47.211 Joining T12I.** T12I's `privacy.eraseRecord` calls `erasePersonalOnRecord`, `privacy.eraseMember` calls `forgetPersonal`, and the admin's exports carry the sentence. Whichever of TUP2 and T12I lands second does it, with a case for each: a customer erased by an admin while a colleague holds a note on them. If T12I is not in `main` when this track
  closes, its last step adds these three lines to `autobuild/specs/T12I/SPEC.md` (Q12.109, Q12.110, Q12.111).
- **Q47.207 The canary.** `packages/server/test/personal/canary.test.ts`: a user with own fields of every type and values that hold marks found nowhere else, on records colleagues also read. Then every way out is run and its whole answer
  searched, by a colleague of the same role, an admin with every grant, another tenant and an API key where it exists: list, get, labels, totals, history, search, CSV, report export, print and PDF, change feed,
  outbox rows, audit list, comments and notices, device copy, record export for import, workflow (as the owner too), script, reporting copy, AI chat's context and tools, `config.resolved`, error reports and logs. Also no row hidden by Q47.14 in the audit list or its export, whatever filter is asked, after changes by the user, by the sweep and by an erasure. The case "changed by the assistant" (the admin's list after TAS6 set a value) is added by whichever of TAS6 and TUP2 lands second. At least 20 ways; the list is held against the router, so that a new
  procedure that answers records without a line in the test fails. The owner's own exports hold nothing either.
- **Q47.208 In the full export.** `exportTenant` contains both tables, `purge_tenant` empties them, a restore brings them back: one case each, so that the owner's default is a tested fact. A restore of a company rewinds its members' own values too and can bring back what `forgetPersonal` erased: T12I's list of erasures is run again after a
  restore (its hook in `packages/server-admin/src/restore/replay.ts`).
- **Q47.209 For the client.** `usePersonalValues(typeId, recordIds)` in `packages/runtime/src/personal/values.ts`: no request unless `personal.fields` has a field of that type; batches of 200; kept in memory only, never in the device copy.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KUP2 nothing leaks | 0 marks found, at least 20 ways out, 4 kinds of caller | `pnpm test packages/server/test/personal/canary.test.ts` |
| KUP6 scale | 5,000 tenants, 5,000,000 rows: the statement of `values.get` for 200 records p95 ≤ 15 ms, index scans only | `node tools/kpi/personal.mjs --only KUP6 --gate` |
| KUP7 the sweep, second half | access lost and returned, killed at each point, twice: 0 values deleted that a sweep of the last 30 days found in reach; 0 left over; a removed type and an emptied access included; one user with the full 20,000 records done within one run of 60 s | `… --only KUP7 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `personal.fields` on, a user can have fields of their own by asking the assistant (TAS6); they are drawn with TUP6. Nobody else learns that they exist. The company's full export contains them, and the text beside "new field of my own" will say so.

## Independent review

Reads: every line that names the two tables, `person.ts` first; the order "re-check, then read"; that the canary's list of ways out is complete; attack cases 2, 3, 6, 12, 13, 15 of design section 9. It is a change to permissions (`docs/REQUIREMENTS.md` section 12): Fable, high, before the merge
(`autobuild/COORDINATION.md` section 13, point 1); if the account has no Fable left, Opus at high and a line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

`docs/contracts/records.md`: a new clause 6.17 at the end of section 6 (6.16 is the last today): own values are kept beside the record tables, answered after `getMany`, unknown to every method of 6.1 to 6.16. No existing clause changes. Reason in `docs/DECISIONS.md`.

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
