# Contract: record storage and the expression format

Pins R35 to R37, and the record side of R7, R8, R23 and R43. Types and constants: `packages/records/src/contract.ts`. The frozen files in `packages/records/test/contract/` cite the clauses below (§8); the code is built to satisfy them. A clause is never edited by a build step; a later step may only append a section "Deviations".

## 1. Tables (schema `tenant`)

- **1.1** `records` holds every record of a type with `storage: 'json'`:

  ```sql
  create table tenant.records (
    tenant_id uuid not null,
    id uuid not null,
    type_id uuid not null,
    owner_id uuid,
    created_at timestamptz not null default now(),
    created_by uuid,
    updated_at timestamptz not null default now(),
    updated_by uuid,
    version int not null default 1,
    deleted_at timestamptz,
    data jsonb not null default '{}',
    primary key (tenant_id, id),
    constraint records_version_min check (version >= 1),
    constraint records_data_object check (jsonb_typeof(data) = 'object')
  );
  ```

- **1.2** `rt_sample` is the one typed table: the same ten system columns in the same order, one column per column kind (§2.1), and `extra`:

  ```sql
  create table tenant.rt_sample (
    -- tenant_id … deleted_at exactly as in tenant.records
    c_text text,
    c_numeric numeric,
    c_money bigint,
    c_money_currency text,
    c_date date,
    c_timestamptz timestamptz,
    c_boolean boolean,
    c_jsonb jsonb,
    c_uuid uuid,
    extra jsonb not null default '{}',
    primary key (tenant_id, id),
    constraint rt_sample_version_min check (version >= 1),
    constraint rt_sample_extra_object check (jsonb_typeof(extra) = 'object'),
    constraint rt_sample_money_pair check ((c_money is null) = (c_money_currency is null))
  );
  ```

- **1.3** Indexes, the same pair on both tables (`<t>` is `records` or `rt_sample`). Later steps may add indexes; these stay.

  ```sql
  create index <t>_type_idx on tenant.<t> (tenant_id, type_id, id) where deleted_at is null;
  create index <t>_owner_idx on tenant.<t> (tenant_id, type_id, owner_id) where deleted_at is null;
  ```

- **1.4** `json` storage (R35): the custom values of a record are one JSON object in `data`, keyed by the permanent field id, never by a short key or a name. A value has the stored form of §2.1. A field without a value has no key; JSON `null` is never stored.
- **1.5** `table` storage (R36): the type names its table (`RecordTypeDef.table`, today only `rt_sample`; typed tables are created by migrations only). A field that names a `column` is stored there; a `money` field uses `<column>` for the amount and `<column>_currency` for the code; a field without a `column` is stored in `extra`, exactly as §1.4 stores it in `data`. A field without a value is SQL `NULL` in its column.
- **1.6** System values are real columns in both tables (R35): `type_id`, `owner_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `version`, `deleted_at`. Times are `timestamptz`, written at millisecond precision so that a `RecordRow` gives them back exactly. Deletion is soft: `deleted_at` is set and the row stays (§6.10).
- **1.7** Both tables follow tenancy.md §2: `tenant_id` first in the primary key, `select tenant_fn.protect('tenant.<t>')` in the creating migration, the default grants of a tenant data table for both app roles.
- **1.8** Side tables (design part 03, section 3), all in schema `tenant`, created empty by migrations `0300` to `0305`, protected like every tenant table and without foreign keys; a row that copies record data is keyed by tenant, type id and record id. `record_versions` (one row per version of a record: `type_id`, `record_id`, `version` after the write, `action` `create`, `update` or `delete`, `changes` in the form of §6.12, `base_version`, `cause`, `actor_user_id`, `actor_staff_id`, `command_id`, `at`; append-only, the app roles may only select and insert), `record_links`, `record_unique_fields`, `record_unique_keys` and `record_counters` are written by the record store alone, inside the `commitChange` of the record write they belong to (or of a system write of the store); no other code inserts, changes or deletes their rows. `command_log` is written only through the repeat-safe helper of `@erp/db` that the store's writes use. In `file_objects` the record store alone sets `type_id`, `record_id`, `field_id`, `attached_at` and `detached_at`; the file procedures write the rest. Readers of `record_versions` other than the store do not exist: history reaches a caller only through `history` (§6.13).

## 2. Field types (`@erp/records/model`)

- **2.1** The sixteen types (R7; `multiReference` and `attachment` added by part 03). `FIELD_TYPES` in `contract.ts` is this table as data. "Kind" is the typed-column kind and the SQL type `fieldSql` gives the value on both storage settings (§5). Every type also has the operator `empty`.

  | Type | Stored JSON | Cast from JSON | Kind | Operators | Sort | Group | Sum, avg |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | `text` | string, 1 to 500 characters, one line | `->>` | `text` | `eq ne in contains startsWith` | yes | yes | no |
  | `longText` | string, up to 20000 characters | `->>` | `text` | `contains startsWith` | no | no | no |
  | `number` | number | `(->>)::numeric` | `numeric` | `eq ne lt lte gt gte in` | yes | yes | yes |
  | `money` | `{ "amount": 1050, "currency": "EUR" }` | `(->'amount')::bigint`, `->>'currency'` | `money`: `bigint` and `<column>_currency text` | `eq ne lt lte gt gte` | yes | no | yes, per currency |
  | `date` | `"YYYY-MM-DD"` | `(->>)::date` | `date` | `eq ne lt lte gt gte in` | yes | yes, also by period | no |
  | `dateTime` | `"YYYY-MM-DDTHH:mm:ss.sssZ"` | `(->>)::timestamptz` | `timestamptz` | `eq ne lt lte gt gte in` | yes | by period only | no |
  | `boolean` | `true` or `false` | `(->>)::boolean` | `boolean` | `eq ne` | yes | yes | no |
  | `choice` | option id (string) | `->>` | `text` | `eq ne in` | yes, in option order | yes | no |
  | `multiChoice` | array of option ids | `->` | `jsonb` | `hasAny hasAll` | no | no | no |
  | `reference` | record id, lower-case UUID | `(->>)::uuid` | `uuid` | `eq ne in` | no | yes | no |
  | `user` | user id, lower-case UUID | `(->>)::uuid` | `uuid` | `eq ne in` | no | yes | no |
  | `email` | string, lower case | `->>` | `text` | as `text` | yes | yes | no |
  | `phone` | string of digits, may start with `+` | `->>` | `text` | as `text` | yes | yes | no |
  | `url` | string, `http` or `https` | `->>` | `text` | as `text` | yes | yes | no |
  | `multiReference` | array of record ids, lower-case UUIDs | `->` | `jsonb` | `hasAny hasAll` | no | no | no |
  | `attachment` | array of file ids, lower-case UUIDs | `->` | `jsonb` | `hasAny hasAll` | no | no | no |

  Money is whole minor units plus an ISO 4217 code (R43): 10.50 EUR is `{ "amount": 1050, "currency": "EUR" }`. A date-time is an instant in UTC, always in the form `Date.prototype.toISOString()` gives; a date has no time and no zone (R43). Classes, used for comparison (§4.3): `text` (`text`, `longText`, `email`, `phone`, `url`), `id` (`reference`, `user`), `multiChoice` (`multiChoice`, `multiReference`, `attachment`), and every other type is a class of its own.
- **2.2** `normalizeValue(field, input): { ok: true, value } | { ok: false, code }` gives the stored form, `value: null` for "no value", or the reason of a refusal. It is pure and the same in the browser and on the server. Rules, in this order:
  - `null` and `undefined` give `null`. For the types stored as a string, an input that is not a string is `invalid_type`, and a string that is empty after trimming gives `null`.
  - `text`: trimmed; more than 500 characters `too_long`; a line break `invalid_format`. `longText`: kept as it is; more than 20000 characters `too_long`.
  - `number`: a finite JavaScript number, otherwise `invalid_type` (no string is converted); magnitude above 2^53 − 1 `out_of_range`; `-0` becomes `0`.
  - `money`: an object with a number `amount` and a string `currency`, otherwise `invalid_type`; `amount` a safe integer and `currency` matching `^[A-Z]{3}$`, otherwise `invalid_format`; other members are dropped.
  - `date`: trimmed, `YYYY-MM-DD` and a real calendar day, otherwise `invalid_format`. `dateTime`: trimmed, `YYYY-MM-DDTHH:mm[:ss[.s{1,3}]]` followed by `Z` or `±hh:mm`, a real day and time, otherwise `invalid_format`; stored converted to UTC in the form of §2.1.
  - `boolean`: `true` or `false`, otherwise `invalid_type`.
  - `choice`: trimmed, the id of one of `field.options`, otherwise `unknown_option`. `multiChoice`: an array of strings, otherwise `invalid_type`; each an option id, otherwise `unknown_option`; stored without duplicates in the order of `field.options`; an empty array gives `null`.
  - `reference`, `user`: trimmed and lower-cased, a UUID (`8-4-4-4-12` hex digits), otherwise `invalid_format`. Whether the target exists is not checked.
  - `email`: trimmed; more than 254 characters `too_long`; must match `^[^\s@]+@[^\s@]+\.[^\s@]+$`, otherwise `invalid_format`; stored lower-cased.
  - `phone`: spaces and the characters `( ) . -` are removed; the rest must match `^\+?[0-9]{3,15}$`, otherwise `invalid_format`.
  - `url`: trimmed; more than 2000 characters `too_long`; must parse as a URL with protocol `http:` or `https:`, otherwise `invalid_format`; stored as trimmed.
  - `multiReference` (record ids) and `attachment` (file ids): an array of strings, otherwise `invalid_type`; each entry trimmed and lower-cased, a UUID, otherwise `invalid_format`; stored without duplicates in the given order (the first place of an id counts); more than 100 entries (`multiReference`) or 20 (`attachment`) after duplicates are removed `too_long`; an empty array gives `null`. Whether the records or files exist is not checked here.
- **2.3** `validateValues(type, input, mode): { values, issues }` checks the values of a create or an update; `input` is keyed by field id. Per key: no field of the type has that id (a short key included) → issue `unknown_field`; a refused value → issue with the code of §2.2; a value that normalizes to `null` on a `required` field → `required`. With `mode: 'create'` every `required` field missing from `input` is `required` too, and `values` holds only the fields that have a value. With `mode: 'update'` the input is a patch: `values` holds a normalized value for a field to set and `null` for a field to clear; a field that is not in `input` is not in `values`. Every issue is `{ path: <the key as given>, code }`; a key with an issue is not in `values`.
- **2.4** `FieldDef.indexed` asks storage to keep filters, sorting and grouping on that field fast. How is an implementation matter of a later step. It never changes a result: every frozen suite must pass unchanged with every sample field marked `indexed` (`pnpm test:contract:indexed`, §7.1).
- **2.5** System fields. A field is named by a `FieldRef`: the id of a custom field or one of the names in `SYSTEM_FIELDS`. Each system field behaves as a field of the given type: `id` (`reference`), `ownerId`, `createdBy`, `updatedBy` (`user`), `createdAt`, `updatedAt` (`dateTime`), `version` (`number`). Exceptions: `id` is sortable and not groupable. `deleted_at` is not a field.

## 3. Schema and policy (`@erp/records/model`)

- **3.1** `SchemaView = { types: RecordTypeDef[] }` is all a store knows about record types (R7: types and fields are data). `RecordTypeDef`: `id`, `key`, `storage` (`'json'` or `'table'`), `table` (table storage only), `labelFieldId` (optional), `fields`. `FieldDef`: `id`, `key`, `type`, and optionally `required`, `indexed`, `column` (table storage), `options` (`{ id }[]`, for `choice` and `multiChoice`, in their order), `targetTypeId` (`reference` and `multiReference`), `unique` (a boolean: no two live records of the type hold the same value), `onDelete` (`clear`, `block` or `cascade`: what deleting the record a `reference` or `multiReference` points at does to the pointing record), `autoNumber` (`{ prefix?, digits? }`: the store gives a `text` field the next number of the type). Where the store applies the three options it says so; this section only defines them. Labels and other display settings are not part of it.
- **3.2** `schemaIssues(schema): ValidationIssue[]` is empty for a sound schema. The path is `types.<type id>` or `types.<type id>.fields.<field id>`. Codes: `invalid_id` (an id that is not a lower-case UUID); `duplicate_id` (a type id used twice, or a field id used twice anywhere in the schema; reported at the later one); `invalid_key` (a key not matching `^[a-z][a-z0-9_]{0,39}$`); `duplicate_key` (two types, or two fields of one type, with one key; at the later one); `invalid_storage` (a `table` type whose `table` does not match `^[a-z][a-z0-9_]{0,62}$`, or a `json` type with a `table`); `invalid_column` (a `column` on a `json` type, one not matching that pattern, or a column used twice, `<column>_currency` of a money field included); `invalid_options` (a choice type without options, an option id not matching `^[A-Za-z0-9_-]{1,64}$` or used twice, or options on another type); `invalid_target` (a `reference` whose `targetTypeId` is no type of the schema, a `multiReference` without a `targetTypeId` that is a type of the schema, or a target on another type); `invalid_setting` (`unique: true` on a type other than `text`, `number`, `date`, `email`, `phone`, `url` and `reference`; `unique: true` together with `autoNumber`; `autoNumber` on a type other than `text`, with a `prefix` longer than 20 characters or with a character outside `[A-Za-z0-9 _./-]`, or with `digits` that is not an integer from 1 to 12; `onDelete` on a type other than `reference` and `multiReference`; one issue per field however many of these apply); `invalid_label` (`labelFieldId` is not a `text`, `email`, `phone` or `url` field of the type).
- **3.3** Ids and short keys are permanent (R35). `schemaChangeIssues(before, after)` reports, for every type and field present in both by id: `key_changed` (the key differs), `type_changed` (the field type differs), `storage_changed` (at the type: `storage` or `table` differs; at the field: `column` differs). Added and removed types and fields, and changed flags or options, are no issue. Whoever stores a schema refuses a change with an issue.
- **3.4** `AccessPolicy = { types: Record<typeId, TypePolicy>, all?: TypePolicy }`. `TypePolicy`: `read`, `create`, `update`, `delete`, each an `AccessRule = { allow: boolean, when?: Expr }`, and `hidden` and `readonly`, lists of field ids. `allow: false` never allows; `allow: true` with `when` allows for the records on which `when` is true (§4). A type without an entry has the policy `all`, or allows nothing when `all` is absent. How a policy is computed and everything the store does with it is `docs/contracts/permissions.md`.
- **3.5** `systemPolicy()` (`@erp/records/system`) returns `{ types: {}, all }` where `all` allows the four actions without condition and hides and locks nothing.

## 4. Expressions (`@erp/records/expr`)

- **4.1** A filter, display condition or permission condition is JSON, never code or SQL (R37): `{ "v": 1, "root": Node }` with exactly these members. A node has exactly the members shown:

  | Node | Meaning |
  | --- | --- |
  | `{ "op": "and" \| "or", "args": Node[] }` | 0 to 100 args; `and` of none is true, `or` of none is false |
  | `{ "op": "not", "arg": Node }` | plain negation |
  | `{ "op": "eq" \| "ne" \| "lt" \| "lte" \| "gt" \| "gte" \| "contains" \| "startsWith", "left": Operand, "right": Operand }` | a comparison |
  | `{ "op": "in" \| "hasAny" \| "hasAll", "left": Operand, "right": Operand[] }` | 1 to 200 entries |
  | `{ "op": "empty", "arg": Operand }` | true when the operand is null (§4.5) |

  The root has depth 1 and each `and`, `or`, `not` adds one for its children; more than depth 10 (`EXPR_MAX_DEPTH`) or more than 200 nodes is `too_complex`.
- **4.2** An operand is an object with exactly one member: `{ "field": FieldRef }` (§2.5; a custom field by its id, never by its short key), `{ "value": Literal }` (a string, a finite number, a boolean, or money `{ amount: safe integer, currency: ^[A-Z]{3}$ }`; never `null`), or `{ "var": name }`. Variables come from the `Scope`: `user.id` (`scope.user.id`, null when nobody is signed in), `now` (`scope.now`, a date-time in the stored form), `today` (`scope.today`, a date; the UTC date of `now` when absent), `page.<name>` and `vars.<name>` (`scope.page`, `scope.vars`; `<name>` matches `^[A-Za-z][A-Za-z0-9_]{0,63}$`; a missing entry is null).
- **4.3** Every comparison and list node has one type. It is the type of its first field operand (`left`, then `right` in order). Without a field operand it is `user` for the first `user.id`, `dateTime` for `now`, `date` for `today`; else `text`, `number`, `boolean` or `money` by the JSON kind of the first literal; else by the kind of the first non-null variable value; else `text`. The operator must be one the type has (§2.1), otherwise `operator_not_allowed`; `hasAny` and `hasAll` therefore need a field of class `multiChoice` (`multiChoice`, `multiReference`, `attachment`), and it must be their `left` (otherwise `operator_not_allowed` too). Then every other operand must fit, otherwise `type_mismatch`: a field must be of the same class (§2.1), and an entry of `hasAny` or `hasAll` may not be a field at all; a literal must be a stored value of the class (`text`, `choice`, `multiChoice` entries: any string; `number`: a number; `boolean`; `money`; `date`: a real `YYYY-MM-DD`; `dateTime`: the exact stored form; `id`: a lower-case UUID); `user.id`, `now` and `today` must be of the class. A `page` or `vars` value that does not fit is not an error: it counts as null.
- **4.4** Operators. `eq`: the same value: for the `text` class exact and case-sensitive, for `money` the same amount and currency. `ne` is exactly `not eq`. `lt`, `lte`, `gt`, `gte`: numeric for `number`, chronological for `date` and `dateTime`; for `money` true only when the currencies are equal and the amounts compare so. `contains` and `startsWith` ignore case: both sides are lower-cased (SQL `lower(x collate "und-x-icu")`, browser `toLowerCase()`) and compared as plain text; `%` and `_` are ordinary characters and the empty string is contained in every value. `in`: `left` equals one of the entries. `hasAny`, `hasAll`: the stored array contains one, or every one, of the entries.
- **4.5** Null rules. Logic is two-valued; there is no "unknown". A null operand is a field without a value, a system value that is null, a variable that is missing, null or unfit (§4.3). `eq`, `lt`, `lte`, `gt`, `gte`, `contains`, `startsWith` are false when an operand is null (two nulls are not equal), so `ne` is true. Null entries of `in`, `hasAny` and `hasAll` are skipped; the three are false when `left` is null or no entry is left. `not` simply negates, so `not lt` on a missing value is true while `gte` is false. `empty` is true for a null field or variable and false for every literal; zero, `false` and an amount of 0 are values.
- **4.6** Errors are an `ExprError` with a `reason`: `invalid_shape` (§4.1, §4.2: anything but the members shown, an unknown operator or variable, SQL text), `unsupported_version` (`v` is an integer other than 1), `too_complex`, `unknown_field` (a `FieldRef` that is neither a system name nor a field id of the type, or any field operand when there is no record or resolver), `operator_not_allowed`, `type_mismatch`. The whole expression is checked before anything is evaluated, so an error in a branch that would not be reached is still an error. `ExprError` is defined in `contract.ts` (the browser cannot load the classes of `@erp/db`); the store turns it into a `ValidationError` (§6.2).
- **4.7** Functions. `parseExpr(input: unknown): Expr` checks shape, version and complexity. `evaluate(expr, record, scope): boolean` (browser) takes `record = { type, row }` (`row`: the `RecordRow` members, each optional except `values`; a missing one is null) or `null`. `compileExpr(expr, resolve, scope, { firstParam = 1 }?): { sql, params }` (`packages/records/src/sql/compile.ts`) takes `resolve: (ref) => FieldSql` (normally `fieldSql` of one type; it throws `unknown_field`) or `null`; `sql` is a boolean SQL expression over the row alias `r` that is true exactly for the rows on which the expression is true; every literal and variable value is a parameter (`params[i]` is placeholder `$<firstParam + i>`) and never part of the text. Both functions give the same result for every case of `expr-cases.json`, and SQL gives it on both storage settings (R36, R37).
- **4.8** A new version. `v: 1` documents stay valid forever and are never rewritten in place. A version `n + 1` adds its schema beside the old ones and a pure `upgrade` from `n`; `parseExpr` accepts every known version and returns the newest form, which is all `evaluate` and `compileExpr` take; an unknown `v` is `unsupported_version`, never a best effort. `expr-cases.json` gets cases with the new `v`; existing cases are neither edited nor removed.

## 5. `fieldSql`

`fieldSql(type, ref): FieldSql` in `packages/records/src/sql/field-sql.ts` is the only place that turns a field into SQL; filters, sorting, totals and permission conditions all go through it (R36). It returns `{ type, sql, currencySql?, field? }`: SQL over the row alias `r` whose SQL type is the kind of the field type (§2.1) on both storage settings and whose value is `NULL` when the field has no value. With `D` = `r.data` (`json` storage) or `r.extra` (a field of a `table` type without `column`):

| Kind | From JSON | From a column |
| --- | --- | --- |
| `text` | `(D->>'<id>')` | `r."<column>"` |
| `numeric`, `date`, `timestamptz`, `boolean`, `uuid` | `(D->>'<id>')::<kind>` | `r."<column>"` |
| `jsonb` | `(D->'<id>')` | `r."<column>"` |
| `money` | `sql`: `(D->'<id>'->>'amount')::bigint`, `currencySql`: `(D->'<id>'->>'currency')` | `r."<column>"`, `r."<column>_currency"` |

A system field is `r.<column>` of `SYSTEM_FIELDS`, `version` cast to `numeric`. Any other `ref`, a short key included, is `ExprError('unknown_field')`. A field id must be a UUID and a column or table name must match `^[a-z][a-z0-9_]{0,62}$` before it enters SQL text; nothing else from a schema or a request ever does. For an `indexed` field a later step may return other SQL of the same type and value (§2.4).

## 6. The record store (`@erp/records`)

- **6.1** `createRecordStore({ db, schema, policy, actor, now? }): RecordStore`. Reads run inside `db.read`, writes are one `commitChange` each (tenancy.md §5). `now` is the clock (default `() => new Date()`). Errors: `ForbiddenError` and `ValidationError` of `@erp/db`, `NotFoundError` and `ConflictError` of `contract.ts`. A `typeId` that is not in `schema` is `NotFoundError` in every method. A row is a `RecordRow`: `id`, `typeId`, `ownerId`, `createdAt`, `createdBy`, `updatedAt`, `updatedBy`, `version`, and `values` keyed by field id with the stored forms of §2.1; a field without a value has no entry. Rows with `deleted_at` set do not exist for any method (§6.10). What a policy changes is permissions.md; with `systemPolicy()` everything below holds as written.
- **6.2** `list({ typeId, filter?, sort?, cursor?, limit?, scope? }): { rows, nextCursor }` (R8). `filter` goes through `parseExpr` and `compileExpr` with the scope `{ user: { id: actor.userId }, now: now().toISOString(), ...scope }`; a query may give only `today`, `page` and `vars`. An `ExprError` becomes a `ValidationError` with the one issue `{ path: 'filter', code: <reason> }`.
- **6.3** Sorting. `sort` is up to 3 entries `{ field, dir: 'asc' | 'desc' }`. An unknown field is `{ path: 'sort', code: 'unknown_field' }`, a type that is not sortable (§2.1, §2.5) `not_sortable`, a field named twice, a fourth entry or another `dir` `invalid_sort`. Order per key: `number` numeric; `date`, `dateTime` chronological; `boolean` false first; the `text` class by `collate "und-x-icu"`; `choice` by the position of the option in `field.options` (a value that is no option counts as no value); `money` by currency code (`collate "C"`), then amount. Rows without a value come last in both directions (`nulls last`). Ties, and the whole order when `sort` is empty, are broken by `id` ascending, whatever the directions.
- **6.4** Paging is keyset on the sort keys plus `id`. `nextCursor` is null exactly when no row follows the page. A cursor is `base64url(JSON.stringify({ v: 1, q, k, id }))`: `id` of the last row of the page, `k` the values of its sort keys in the order of `sort` in their stored JSON form (null for no value), `q` a fingerprint of `typeId`, `filter` and `sort` chosen by the store. The next page starts strictly after that position; pages of any sizes together return every row once and in order while the data does not change. `limit` may differ from page to page. A cursor that does not decode, or comes from a query with another type, filter or sort, is `{ path: 'cursor', code: 'invalid_cursor' }`.
- **6.5** `limit` defaults to 50 (`LIST_LIMIT_DEFAULT`) and is an integer from 1 to 200 (`LIST_LIMIT_MAX`); anything else is refused with `{ path: 'limit', code: 'out_of_range' }`, never clamped.
- **6.6** `get(typeId, id)` returns the row, or `null` when no record of that type has the id (also when `id` is no UUID). `labels(typeId, ids)` takes at most 200 ids (more: `{ path: 'ids', code: 'out_of_range' }`) and returns a map from each id of an existing record of the type to its label: the value of the type's `labelFieldId` field, or `''` when the type has none or the record has no value there. Other ids are absent from the map.
- **6.7** `totals({ typeId, filter?, groupBy?, measures, scope? }): { groups, truncated }` (R8). `measures`: 1 to 10 of `{ fn: 'count' }` (rows) and `{ fn: 'sum' | 'avg', field }` on a `number` or `money` field; otherwise `{ path: 'measures', code }` with `unknown_field`, `not_totalable` or `invalid_measures`. `groupBy`: `{ field, period? }`; without `period` the field must be groupable, with `period` (`day`, `week`, `month`, `quarter`, `year`) it must be a `date` or `dateTime`; otherwise `{ path: 'groupBy', code }` with `unknown_field` or `not_groupable`. A group is `{ key, values }` with one value per measure in order.
  - Values: `count` is an integer. `sum` of a number is a number, 0 when no row has a value; `avg` is a number, `null` when no row has a value. For money both are `[{ currency, amount }]`, one entry per currency in code order, `[]` when no row has a value; `amount` is whole minor units, an average rounded half away from zero. Rows without a value are skipped by `sum` and `avg`.
  - Keys: the stored value (`text` class, `choice`, `reference`, `user`: string; `number`; `boolean`; `date`: `YYYY-MM-DD`); for a period the first day of the period as `YYYY-MM-DD`, computed in UTC for a `dateTime`, weeks starting on Monday; `null` for the rows without a value.
  - Without `groupBy` the result is exactly one group with `key: null`, also when no row matches. With `groupBy` there is one group per key that occurs and none when no row matches. Groups are ordered by key ascending as §6.3 orders the field, the `null` group last. At most 1000 groups (`TOTALS_GROUPS_MAX`) are returned, the first in that order, and `truncated` says whether more exist.
- **6.8** `create(typeId, { id?, values }): RecordRow`. `id` is a lower-case UUID from the caller's `newId()` (otherwise `{ path: 'id', code: 'invalid_id' }`; an id already used in the table of the type, by a deleted row too, `id_taken`), or the store makes one. `values` go through `validateValues(type, values, 'create')`; any issue is a `ValidationError` with those issues. The row gets `version` 1, `owner_id`, `created_by` and `updated_by` = `actor.userId`, `created_at` = `updated_at` = the time of the transaction. `create` also takes `commandId`, which makes it repeat-safe (§6.14).
  - Unique fields (design part 03, D10). A field with `unique` is enforced once its state in `tenant.record_unique_fields` is `building` or `active` (never while `failed` or without a state row). Then `create`, and `update` (§6.9, a merged one too), keep one row of `tenant.record_unique_keys` per record and field, keyed by the SHA-256 hash of the value's canonical form (`text`, `email`, `phone`, `url`: Unicode NFC, lower-cased; `number`: `String(value)`; `date`, `reference`: as stored), in the transaction of the write; an empty value holds no key. A value whose key another live record of the type holds is `ValidationError` with `{ path: <field id>, code: 'not_unique' }`, once per such field, raised by the write after the permission checks; the unique constraint of the key decides, so of two writes of one value at the same time one succeeds. The error names no record and no value. Keys are per tenant.
- **6.9** `update(typeId, id, { expectedVersion, values }): RecordRow` (R23). `values` is a patch through `validateValues(type, values, 'update')`: a value sets the field, `null` clears it, any other field stays. `expectedVersion` (a positive integer, else `{ path: 'expectedVersion', code: 'out_of_range' }`) is compared with the stored `version` in the statement that writes. On a match the row is written with `version + 1`, `updated_at` now and `updated_by` = `actor.userId`, and returned; every successful update adds exactly 1 to the stored version, also one that changes no value and also a merged one. A mismatch follows the merge rule (decision 013; design part 03, D5), with `cur` the stored version and `exp` the `expectedVersion`: `exp > cur` writes nothing and throws `ConflictError`. `exp < cur`: with the row locked, the store reads the history rows (§6.13) of the versions `exp + 1` to `cur`; `touched` is the union of the field ids in their `changes`, and `mine` the fields of the validated patch (after the locked keys of permissions.md §4.1 were dropped) whose new value differs from the stored one. When `mine` and `touched` share no field, the patch is applied to the stored row, which gets version `cur + 1`, and the history row of the write carries `base_version` = `exp`; otherwise nothing is written and the store throws `ConflictError` with `fields`, the shared field ids, sorted. When not exactly `cur - exp` history rows are found, or `cur - exp` is more than 50, nothing is written and the store throws `ConflictError` without `fields`, so a record written without history never merges. A `remove` with an older version is never merged (§6.10). `update` also takes `commandId`, which makes it repeat-safe (§6.14).
- **6.10** `remove(typeId, id, { expectedVersion })` is a soft delete under the same version rule: it sets `deleted_at` and `updated_at` to now, `updated_by`, and `version + 1`. Afterwards the record does not exist: `get` is `null`, `update` and `remove` are `NotFoundError`, and `list`, `totals` and `labels` never see it. Its id stays taken. There is no restore. `remove` also takes `commandId`, which makes it repeat-safe (§6.14).
  - Links (design part 03, D7 and D9). For every `reference` and `multiReference` value of a record the store keeps one `record_links` row (§1.8) per id in the value, with the tenant id of the write, inside the `commitChange` of the `create` or `update` that set the value: an id that enters the value gets a row, an id that leaves it loses its row. The value in the record stays the source; no method returns link rows, and the target of a value is still not checked when it is set (§6.8).
  - `remove` is refused with `ReferencedError` (`code: 'REFERENCED'`, of `contract.ts`, with no members besides the message) when a record that is not deleted points at the record through a `reference` or `multiReference` field of the store's schema whose `onDelete` is `block` and whose `targetTypeId` is the record's type; nothing is written. It is refused whether or not the caller may read the pointing record, and the error names nothing of it. The record itself, a deleted pointing record and a field without `block` never refuse. A stale `expectedVersion` is still `ConflictError`, never merged (§6.9).
  - What the record holds is released in the transaction of the delete: its link rows.
  - Its unique keys (§6.8) are released in the same transaction, so another record may take its values; so are those of a record a delete rule deletes (`cascade`), and a delete rule that empties a unique field (`clear`) releases that key.
- **6.11** `ConflictError` (`code: 'CONFLICT'`) carries `current`, the stored row at that moment as the caller may see it, so nothing is overwritten silently and the caller can show what changed. After a refused merge (§6.9) it also carries `fields`, the sorted ids of the fields this save and a save since its `expectedVersion` both changed; otherwise it has no `fields`. Order of refusals for `update` and `remove`: unknown type or record `NotFoundError`, then the policy `ForbiddenError`, then `ValidationError`, then `ConflictError`; for `remove` then `ReferencedError` (§6.10) last.
- **6.12** Each successful write is one `Change` with one audit row and one outbox event; a refused write leaves neither (tenancy.md §5.1). `object` is `{ kind: 'record', id }`.

  | Method | `action` | `audit_log.detail` | Event |
  | --- | --- | --- | --- |
  | `create` | `record.create` | `{ typeId, version: 1, changes }`, every field with a value as `[null, value]` | `record.created` |
  | `update` | `record.update` | `{ typeId, version, changes }`, every field whose stored value changed as `[old, new]`, `null` for no value | `record.updated` |
  | `remove` | `record.delete` | `{ typeId, version, changes: {} }` | `record.deleted` |

  `version` is the version after the write, `changes` is keyed by field id, and the payload of every event is `{ typeId, id, version }`.

- **6.13** History (R23 and decision 007; design part 03, D3 and D4). Every successful `create`, `update` and `remove` writes exactly one `record_versions` row (§1.8) inside its own `commitChange`: `version` is the version after the write, `action` is `create`, `update` or `delete`, `changes` is the `changes` of its audit row (§6.12, which stays as it is), and `actor_user_id` and `actor_staff_id` are those of the actor. An update that changes no value writes a row too. A refused or failed write leaves no row, and a row that cannot be written undoes the write. `history(typeId, id, { cursor?, limit? }): { entries, nextCursor? }` reads them:
  - The record is first looked for as `get` finds it (permissions.md §3.1, §3.2); none, a deleted one, or one the caller may not read now (an unreadable type included) is `NotFoundError`. An unknown type is `NotFoundError`.
  - Entries come newest first (`version` descending). An entry is `{ version, at, action, actor, changes, cause? }`: `at` in the stored date-time form; `actor` is `{ userId, staff, system }`, `staff` true when a staff id made the write (the id is never given), `system` true when neither a user nor a staff id did; `cause` only for system writes.
  - Each entry's `changes` holds only the fields the caller may see now that are still fields of the type (permissions.md §3.4, §3.9). An `update` entry with nothing left is left out; it does not count against `limit`, and neither a count, a cursor nor an empty page shows that it existed. `create` and `delete` entries are always given.
  - `limit` is an integer from 1 to 100 (`HISTORY_LIMIT_MAX`), default 25 (`HISTORY_LIMIT_DEFAULT`); anything else is `{ path: 'limit', code: 'out_of_range' }`. `nextCursor` is present exactly when a further entry follows; it is opaque and stands for the lowest version already returned, and the next page starts strictly below it. A cursor that does not decode or belongs to another record is `{ path: 'cursor', code: 'invalid_cursor' }`.
  - A record written without the store (`insertRawRecord`, rows older than the table) has no rows for those versions; its history holds the versions the store wrote.
- **6.14** Repeat-safe writes (decision 013; design part 03, D6). `create`, `update` and `remove` take an optional `commandId`, a lower-case UUID the client makes once per user action (another value: `{ path: 'commandId', code: 'invalid_format' }`, a `ValidationError` in the order of §6.11).
  - The store claims the id first thing in `authorize`, inside the write's own transaction, in `command_log` (§1.8) through `claimCommand` of `@erp/db`, with the actor's user and staff id, the action (§6.12) and the object: the record for `update` and `remove`, the record type (`{ kind: 'type', id: typeId }`) for `create`, since the store makes the record id. At the end of `apply`, `completeCommand` stores the identifiers `{ typeId, id, version }` of what the write wrote, never values, and the history row of the write (§6.13) carries the id in `command_id`. The claim commits with the write; a refused or failed write rolls it back, so the same id can be sent again.
  - The same id again from the same user (or staff id) for the same action and object writes nothing (no row, history row, audit row or event) and answers as the first call would now: `create` and `update` return the record as `get` finds it for the caller now (§6.6, permissions.md §3), `NotFoundError` when there is none or the caller may not read it now; `remove` returns as a successful remove does. Two equal requests at the same moment give one write: the second claim waits for the first transaction and then answers as above.
  - An id used before by another user or staff id, for another action or another object is `ValidationError` `{ path: 'commandId', code: 'key_reused' }`, and the error holds nothing of the earlier write. Ids are per tenant: an id used in another tenant is new here.
  - Commands are kept 14 days: the daily job `records.commands.sweep` deletes older rows of its tenant (`sweepCommands`, batches of 5,000, each one `Change` with action `command_log.sweep` and event `command_log.swept`). A repeat after that is a new write.

## 7. Test helpers (`@erp/records/testing`)

Only tests and tools import them.

- **7.1** `sampleSchema(): SchemaView` returns the same two types on every call and in every process, with fixed ids: `sample_json` (`storage: 'json'`) and `sample_table` (`storage: 'table'`, `table: 'rt_sample'`). Each has fourteen fields, one per type, in this order with these short keys: `text`, `long_text`, `number`, `money`, `date`, `date_time`, `boolean`, `choice`, `multi_choice`, `reference`, `user`, `email`, `phone`, `url`. In `sample_table` eight fields name a column: `text` `c_text`, `number` `c_numeric`, `money` `c_money`, `date` `c_date`, `date_time` `c_timestamptz`, `boolean` `c_boolean`, `multi_choice` `c_jsonb`, `reference` `c_uuid`; the other six live in `extra`. Options: `choice` has `todo`, `doing`, `done`; `multi_choice` has `red`, `green`, `blue`, in these orders. Both `reference` fields point to `sample_json`. `labelFieldId` is the `text` field. No field is `required`. No field is `indexed`, unless the environment variable `SAMPLE_FORCE_INDEXED` is `1` at the time of the call: then every field is, and nothing else differs.
- **7.2** `insertRawRecord(db, typeId, values, opts?): Promise<RecordRow>` writes one row as it is given, without the store, validation or policy: `values` (keyed by field id, already in stored form) go to `data`, or to the columns and `extra` of a typed table (§1.4, §1.5). `opts`: `schema` (default `sampleSchema()`), `id` (default `newId()`), `ownerId`, `createdBy`, `updatedBy` (default `null`), `createdAt` (default now), `updatedAt` (default `createdAt`), `version` (default 1), `deletedAt` (default `null`; set, the row is a deleted one). It returns the row as written, without `deletedAt`. It writes through one `commitChange` (`action` `record.raw_insert`, `object` `{ kind: 'record', id }`, one event `record.raw_inserted` with payload `{ typeId, id }`), so the write path has no second door.

## 8. Frozen files

In `packages/records/test/contract/`. The tests are listed in `tools/contract-pending.json` until the implementing step removes its entries. `support.ts` is shared by them and frozen with them: in a case, a field name `$<key>` stands for the id of the sample field with that short key.

| File | Pins | Implemented by |
| --- | --- | --- |
| `field-types.test.ts` | §2.1 to §2.3 (R7, R43) | S015 |
| `storage-layout.test.ts` | §1, §3.2, §3.3, §7 (R35, R36) | S015 |
| `expr-cases.json` | §4, the shared cases (R37) | data |
| `expr-browser.test.ts` | §4 through `parseExpr` and `evaluate`, with both sample types (R37) | S016 |
| `expr-sql.test.ts` | §4 through `compileExpr` on both storage settings, §5 (R36, R37) | S016 |
| `store-cases.json` | §6.2, §6.3, §6.7: rows, queries, expected ids in order or expected totals (R8, R36) | data; run by the store tests of S103, built by S017 and S018 |

## Deviations

Appended by S027 (the integration of records and permissions). The clauses above are unchanged; these are the places where the code, as built and reviewed, reads them in a particular way.

- **§3.2 `invalid_target`.** A `reference` field without `targetTypeId` is not reported; only a `targetTypeId` that names no type of the schema, or a target on a field of another type, is `invalid_target`. The clause does not say whether a missing target is an issue (S015).
- **§4.1, §4.6 `too_complex`.** Depth and node count are checked by a walk over the `and`, `or` and `not` nodes before the shape is checked, so a document that is too deep or too large and also malformed further down is `too_complex`, not `invalid_shape`. `compileExpr` and `evaluate` call `parseExpr` again on the expression they get, as a guard against hand-built input (S016).
- **§2.5, §6.7 `groupBy`.** `groupBy` on the system field `id` is `not_groupable` although `id` behaves as a `reference`, which §2.1 calls groupable; §2.5 names `id` as not groupable and the frozen tests require it. A `period` that is not one of the five periods is `not_groupable` (S018).
- **§2.4 `indexed`.** `indexed` has effect for number, date, date-time, choice, reference (relation) and user fields once the field's index is ready, and never changes a result; for every other type it has no effect (T01B).
- **§6.1 reads.** Each read transaction of the store first sets planner settings local to that transaction (`jit` off; for `totals` also `enable_sort` off). They change plans, never results, and no server setting (S026).
- **§7.2 `insertRawRecord`.** With `SAMPLE_FORCE_INDEXED=1` (and no `opts.schema`) it also writes the row's index entries and ready state rows in the same `commitChange` (T01B).
