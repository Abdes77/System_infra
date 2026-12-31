# TUP2S03 · The store of own fields and own values

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S04, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
Report `autobuild/reports/TUP2S03.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Refusals:` (each code, when it comes, and that it tells nothing), `Limits:`. `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

Two files hold every statement a request makes on the two tables: own fields in `@erp/server`, own values in `@erp/records`, the latter answered only after the record store said which records the caller can read now. No procedure yet.

## Read

- autobuild/SPEC.md, "Rules that hold for every step", Q47.203, Q47.204 with their lines "Plan:"; docs/design/part-47.md sections 4 and 9
- packages/records/src/model/personal-field.ts (TUP2S01); migrations 4720 and 4721 (TUP2S02)
- packages/db/src/personal.ts (whole), packages/server/src/personal/makers.ts and forget.ts, docs/HOWTO.md "Add a part of the personal layer" (The code)
- packages/records/src/store/get.ts from line 320 (`getMany`: at most 200 ids; an unknown type throws `NotFoundError`; not readable: `[]`; deleted records are not there), packages/records/src/contract.ts (`NotFoundError`, `RecordStore`), packages/server/src/share/store.ts lines 170 to 330 (`insertShare`: how an error of PostgreSQL is answered without the row)
- packages/config/src/personal/limits.ts; tests to follow: packages/server/test/personal/forget.test.ts and support.ts

## Owns

- packages/records/src/personal/values.ts (new) with its named exports in packages/records/src/index.ts (never `export *`: the check refuses it)
- packages/server/src/personal/fields.ts (new); packages/config/src/personal/limits.ts (one line: `fieldsKept: 200`) and its list in packages/config/test/personal-limits.test.ts
- packages/server/test/personal/own-fields.test.ts, own-values.test.ts (new); docs/DECISIONS.md (`- TUP2S03:`)

## Interfaces

- The user is only ever the one `personalCaller` answers (or the sweep's, or `exportUser`'s); no input names a user. Every statement on the two tables stands in `packages/server/src/personal/` or `packages/records/src/personal/` and takes `ownRows(table, who)` or `ownColumns(table, who)` of `@erp/db` in a hole (their parameters are `$1`, `$2`), for the table it names; one statement, one table. The check `tools/checks/personal-tables.mjs` refuses anything else, also a variable named `personalFields` or `personalValues`.
- **`markPersonal(tx, who, 'fields', on)` is the FIRST write of every change of this part**, also when the mark stands (`packages/db/src/personal.ts`): it takes the lock of the user's row. Later than another write it deadlocks with forgetting; left out, an erasure misses rows. Behind it the user's own changes run one after another, so counts and the search for a `commandId` are safe.
- **One order of locks** behind it: rows of `personal_values` by `(type_id, record_id, user_id)`, then rows of `personal_fields` by `id`, each read `for update` before more than one is changed.
- What a change leaves behind (design D11): audit action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`; one event of topic `personal.changed`, payload `{ userId }`, `feed: { subject: 'personal', userId }`. No record, type, field, label, option or value in the audit row, the event, a log line or an error. Do **not** use `claimCommand`: its log is in the company's archive and would tell of a colleague's field.

**`packages/records/src/personal/values.ts`**
```ts
export interface PersonalValueLimits { valueBytes: number; valueRecords: number }
export function createPersonalValues(deps: { db: TenantDb; store: Pick<RecordStore, 'getMany'>; who: PersonalUser; actor: Actor; limits: PersonalValueLimits; now?: () => Date }): {
  get(typeId: string, recordIds: readonly string[]): Promise<Record<string, Record<string, FieldValue>>>;
  set(typeId: string, recordId: string, values: Readonly<Record<string, unknown>>): Promise<void>;
};
```
- **`get`: `store.getMany` first, then the rows of what it answered, then only live fields.** Repeated ids count once; more than 200: `ValidationError` `{ path: 'recordIds', code: 'out_of_range' }`; an id that is no UUID is like one nobody has. `getMany` that throws `NotFoundError` for the type is an empty answer, never an error; any other error is thrown on. Fields of the caller on this type that are not removed; each stored value through `shownPersonalValue`. The answer names only records with at least one shown value: out of reach, absent and "no own values" are the same nothing (attack 6).
- **`set`: `store.getMany(typeId, [recordId])` first, before the transaction.** Not answered, or an unknown type: the store's `NotFoundError`, the same for both, and nothing written. Then one change: mark; the live fields; per member of `values`: a field that is not a live own field on this type (nobody's, a colleague's, removed, of another type) `{ path: 'values.<id>', code: 'unknown_field' }`; `null` removes; else `normalizePersonalValue`, issues `{ path: 'values.<id>', code }`, all together; the row `for update`; the merged `data`; its JSON in UTF-8 over `valueBytes`: `{ path: 'values', code: 'too_large' }`; a new row when the user has `valueRecords` already: `{ path: 'records', code: 'too_many' }` (counted only for a new row); one upsert that also sets `lost_since = null`. Nothing left in `data`: the row is deleted. An empty `values`, or one with more than 100 members: `{ path: 'values', code: 'out_of_range' }`.
- A value under a removed field stays in `data` (it comes back with `restore`) and counts for the bytes.
- An error of PostgreSQL of class 22 or 23 (the size check): `too_large` for `personal_values_data_size`, else an error with SQLSTATE and constraint name only, never the row (attack 15).
- The statement of `get` that reads the values is an exported constant builder (`personalValuesSql(who)` or alike), so that KUP6 measures the very statement.

**`packages/server/src/personal/fields.ts`** (every function takes `who`; `actor` where it writes)
- `ownFields(tx, who, { typeId?, removed? })` → `(PersonalField & { removedAt: Date | null })[]` by `type_id`, `position`, `id`. A row whose type is outside the twelve or whose options have another form is left out and logged without content.
- `createField(db, actor, who, { typeId, label, type, options?, commandId }, readable: boolean)` → the field. In this order inside one change: mark; the search by `commandId` (found: that field is answered, also a removed one, nothing written, no second audit row, whatever the content says); the issues: `typeId` `unknown_type` when `readable` is false, `label`, `type` `invalid_type`, `options` (`required` for a choice type without one, `not_allowed` for another type, `too_many` over 50, `options.<n>.label` as a label); the counts: 30 live ones on the type, 100 live ones, or `fieldsKept` rows with the removed ones: each `{ path: 'fields', code: 'too_many' }`; the insert, last on its type. Option ids come from `newId()`; an id sent with a new option is `options.<n>.id` `unknown_option`.
- `updateField(db, actor, who, { id, label?, options?, position? })`: at least one of the three; unknown, a colleague's, another tenant's or removed: `NotFoundError`. `options`: an entry with an `id` must be one of the field's, without one it is new; one left out is taken away and its values stay unshown, **the type never changes**. `position` is the place on the type (0 first, past the end last); the type's live fields are numbered again from 0.
- `removeField` sets `removed_at`, and answers the same when it is removed already and still kept; `restoreField`: within `lostDays`, else `NotFoundError`; the live limits count again; it stands last.
- `forgetFields(tx, who)` → `{ read, deleted }`: at most `batchRows` rows of values, and when none is left the fields; keys read `for update` in the order above, exactly those deleted. It does not mark (forget.ts holds the row).
- `isPersonalField(ctx, fieldId)` → true only for a live own field of the caller; `personalCaller(ctx, 'read', 'fields')` that refuses with `FORBIDDEN` or `NOT_FOUND` is false, another error is thrown on.
- The mark goes off (`markPersonal(..., false)` as a second call) only when the user has no row in either table.

Why `fieldsKept`: a removed field is kept 30 days, so making and removing in a loop would fill the database (attack 13).

Tests with the real record store and two users of one role. `own values <n>: ...` at least 22: the order "re-check, then read" by counted calls and statements (a store that answers nothing: no statement on `personal_values`); a record deleted, out of reach by a condition, of another tenant, of a type taken away and one never there: byte for byte the same answer in `get` and in `set`; a field of a colleague; each limit at and above it (`valueRecords` with a small limit); `null`; the row that goes; removed and put back; an option taken away; `lost_since` cleared; two `set` at once on one record with different fields keep both; no sentinel in any audit row, event, outbox row, `change_log`, log line or error. `own fields <n>: ...` at least 24: each rule; one `commandId` twice at the same moment gives one field; two creates at 29 give one; a colleague's same `commandId`; the loop of making and removing; `set` and `updateField({ position })` against `forgetPersonal`, 20 rounds each, no deadlock and no row left; every audit row and event in its exact form.

## Done when

- `pnpm test packages/server/test/personal/own-fields.test.ts packages/server/test/personal/own-values.test.ts packages/server/test/personal/forget.test.ts packages/records/test/model/personal-field.test.ts packages/config/test` passes with the counts above
- `node tools/checks/personal-tables.mjs` passes unchanged
- typecheck, then lint, then check pass
- the report has the lines named in the gate note

## What must not change

makers.ts, caller.ts, load.ts, forget.ts, the check, packages/records/src/store, `packages/db/src/personal.ts`.

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S03.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: `getMany` after the read, and its answer not used; `ownRows` replaced by the tenant alone in the read of values, and in the search by `commandId`; `markPersonal` behind the upsert; `NotFoundError` answered with another text for a record out of reach; the row without `for update`; PostgreSQL's own error passed on; removed fields shown; `fieldsKept` not counted.
Read line by line every statement of the two files, and each error text for what it tells. The first four faults are the wall: a green test there is a must.

## Out of scope

- Procedures and part (TUP2S04), sweep (TUP2S05), person.ts (TUP2S06), sorting or filtering by own fields (never).
