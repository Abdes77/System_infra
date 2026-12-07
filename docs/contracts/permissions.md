# Contract: permissions

Pins R9, R10, R11, the permission side of R23 and R33, and the copy rule of SPEC §5. Types and constants: `packages/permissions/src/contract.ts` (server side: `src/server/contract.ts`) and `AccessPolicy` in `packages/records/src/contract.ts`. This document builds on records.md: where it says nothing, records.md holds as written. The frozen files in `packages/permissions/test/contract/` cite the clauses below (§9); the code is built to satisfy them. A clause is never edited by a build step; a later step may only append a section "Deviations".

## 1. Roles and rules (`@erp/permissions`)

- **1.1** A role is data of one tenant (R9): `RoleDef = { id, grants, rules }`, `id` a lower-case UUID. The configuration contract stores exactly this as the body of a `role` object and may add display members (a name); it never changes the meaning of `grants` or `rules`.
- **1.2** `grants` has the seven keys of `GRANT_KEYS`, in this order: `customize`, `manageMembers`, `config.edit.pages`, `config.edit.data`, `config.edit.workflows`, `config.edit.roles`, `config.publish`; each is an optional boolean. Only `true` grants; an absent key is `false`. `customize` opens the builder and the preview, and custom domains, and implies the five `config.*` keys. `manageMembers` opens the member procedures. `config.edit.pages` opens pages, navigation and the theme in the builder; `config.edit.data` record types and fields; `config.edit.roles` roles; `config.edit.workflows` nothing yet; `config.publish` publishing, discarding and rolling back. Grants say nothing about records.
- **1.3** `rules: Record<typeId, TypeRule>`, keyed by record type id. `TypeRule = { read?, create?, update?, delete?, fields? }`. Each action is an `AccessRule = { allow: boolean, when?: Expr }` (records.md §3.4); an absent action is `{ allow: false }`, and `when` beside `allow: false` is ignored. A type without an entry allows nothing.
- **1.4** `fields: Record<fieldId, 'hidden' | 'readonly'>`, keyed by the id of a custom field of the type. A field without an entry is visible and editable. `hidden`: the role neither sees nor writes the field. `readonly`: the role sees it and cannot write it. System fields (records.md §2.5) are never hidden or locked; their names are not keys.
- **1.5** A condition (`when`) is an expression of records.md §4 over the fields of the rule's own type, hidden ones included. It is evaluated with the scope `{ user: { id: actor.userId }, now }` and nothing else: `today` is the UTC date of `now`, and every `page.*` and `vars.*` variable is null. "Own records only" is the constant `OWN_RECORDS`: `{ v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } }`.
- **1.6** Whoever stores a role checks its shape (configuration contract). Nothing below trusts that check: a broken condition fails closed (§2.6, §3.1, §4.2, §4.3).

## 2. `buildAccessPolicy(roles, user)` (`@erp/permissions`)

- **2.1** `buildAccessPolicy(roles: RoleDef[], user: { id: string | null }): AccessPolicy` is pure: no I/O and no clock, the arguments are not changed, and the result is deep-equal for equal input whatever the order of `roles`. `roles` are the roles the user holds (§7.1); a role id that occurs twice counts once, the first. With `user.id` null (nobody signed in) the result is `{ types: {} }`. `all` is never set. Conditions keep the variable `user.id`: the store resolves it from `actor.userId`, which the caller sets to the same user.
- **2.2** `types` has one entry for every type id named in the `rules` of at least one role, and no other. Roles combine by union (R9), per type and per action:
  - no role has `allow: true` for the action → `{ allow: false }`;
  - a role that allows has no `when` → `{ allow: true }`;
  - otherwise `{ allow: true, when }`: with one allowing role its `when` as it is; with several `{ v: 1, root: { op: 'or', args } }`, `args` being the roots of their conditions in ascending order of role id.
- **2.3** `hidden`: the field ids that every role allowing `read` on the type marks `hidden`; empty when no role allows `read`. A field that one reading role shows is visible.
- **2.4** `readonly`: the field ids outside `hidden` that every role allowing `create` or `update` on the type marks `hidden` or `readonly`; empty when no role allows either. So a field is editable as soon as one writing role leaves it open, and a field that a reading role shows and no writing role may write is visible and read-only.
- **2.5** `hidden` and `readonly` hold each id once, in ascending order.
- **2.6** A condition that `parseExpr` (records.md §4.7) refuses never allows. A role whose `when` is refused counts as `allow: false` for that action, in §2.2 to §2.4 alike. A combined condition that is refused (too deep or too large for records.md §4.1) gives `{ allow: false }` for that action. Neither is an error, and neither is ever unconditional.
- **2.7** A consequence of the union, accepted: fields are decided per type, not per record. With role A (reads every record, hides `f`) and role B (reads own records, shows `f`) a user sees `f` on every record.
- **2.8** `grantsOf(roles)` returns the seven keys of `GRANT_KEYS`, each a boolean: a key is `true` when at least one role has it `true`; a `config.*` key (`config.edit.pages`, `config.edit.data`, `config.edit.workflows`, `config.edit.roles`, `config.publish`) is also `true` when at least one role has `customize: true`. `customize` is implied by no other key, and `manageMembers` is implied by none.
- **2.9** `readOnlyPolicy(policy: AccessPolicy): AccessPolicy` is pure: no I/O and no clock, the argument is not changed. The result has the same type ids as `policy.types`, and `all` exactly when `policy` has it; for each of these entries `create`, `update` and `delete` are `{ allow: false }`, and `read`, `hidden` and `readonly` are those of the argument. A store given the result refuses every write (§4) and reads as with the argument. It is the policy of a read-only preview (configuration.md §8.3).

## 3. What the store does with a policy: reading

The record store is the only place that enforces a policy (SPEC §5); no caller filters rows or fields itself. `P` is `policy.types[typeId] ?? policy.all`. `H` is the set of entries of `P.hidden` that are ids of custom fields of the type; other entries are ignored. Everything in §3 to §5 holds on both storage settings and whatever `indexed` says (records.md §2.4).

- **3.1** A type is not readable when `P` is absent, `P.read.allow` is not `true`, or `P.read.when` cannot be compiled (an `ExprError`, for example a field the type no longer has). Then `list`, `get` and `totals` reject with `ForbiddenError` before anything of the query is validated; `labels` returns `{}` and `getMany` returns `[]`. An unknown type is `NotFoundError` first (records.md §6.1).
- **3.2** The read condition. A record on which `P.read.when` is false does not exist for the caller: `list` and `getMany` leave it out, `get` returns `null`, `totals` neither counts nor sums it, `labels` has no entry for its id. The condition is part of the SQL `WHERE` of each of these queries (through `compileExpr` and `fieldSql`, over all fields of the type), never a filter over fetched rows: `limit`, `nextCursor`, group keys and counts are those of the visible records.
- **3.3** The scope of the condition is that of §1.5. A query's `scope` (`today`, `page`, `vars`) reaches the query's own `filter` and nothing else.
- **3.4** Hidden fields are absent from rows (R10). The `values` of every `RecordRow` that leaves the store have no key in `H`: the rows of `list`, `get` and `getMany`, the rows `create` and `update` return, and `ConflictError.current`. Nothing else of the row changes; system values are always present.
- **3.5** A request that names a hidden field is refused exactly like one that names an unknown field (R10). The `ValidationError` carries the issues the store gives when the same place names a field id the type does not have: `{ path: 'filter', code: 'unknown_field' }`, `{ path: 'sort', code: 'unknown_field' }`, `{ path: 'groupBy', code: 'unknown_field' }`, `{ path: 'measures', code: 'unknown_field' }`; messages do not differ either. The refusal does not depend on data or on the field type: a hidden field in a filter branch that could not be reached, on a type without records, or in a `sum` it could not carry anyway, is `unknown_field`.
- **3.6** Cursors carry no hidden value. Sorting by a hidden field is refused (§3.5), so `k` holds values of visible fields and system fields only; `q` and `id` are as in records.md §6.4 and hold no field value. A cursor made while the sort field was visible is not accepted once the field is hidden: the sort is refused first.
- **3.7** Relation labels. `labels(typeId, ids)` is resolved through the policy of `typeId`, the target type of a `reference` field, not through the type that holds the reference. It has entries only for records the caller may read (§3.1, §3.2); when the label field is in `H`, the label of each such record is `''`. The value of a visible `reference` field is returned as stored, also when the caller may not read its target; nothing else about the target leaves the store.
- **3.8** For the records and fields a policy leaves visible, every result and every validation rule of records.md is unchanged. With `systemPolicy()` nothing in this document changes anything.

## 4. What the store does with a policy: writing

Every check runs inside the one `commitChange` of the write (R33): a refused write leaves no change, no audit row and no event. `L` (locked) is `H` plus the entries of `P.readonly` that are ids of custom fields of the type. Conditions use the scope of §1.5.

- **4.1** Hidden and read-only fields are left unchanged on save (R10). Decision: a submitted value for a field in `L` is **ignored, not refused**. Its key is dropped from `values` before validation: it is not validated (no issue, whatever was sent), not written, and not in the audit `changes`. On `update` the stored value stays; on `create` the field has no value. The save succeeds, and an `update` whose keys were all dropped still adds 1 to `version` (records.md §6.9).
- **4.2** `create`, in this order: an unknown type is `NotFoundError`; `P` absent, `create.allow` not `true`, `create.when` not compilable, or a `required` field of the type in `L` (it could not be given) → `ForbiddenError`; `ValidationError` (records.md §6.8); then `create.when` is checked against the **new** row, the row as it is stored (validated values without `L`, `ownerId` = `createdBy` = `updatedBy` = `actor.userId`, `version` 1): false is `ForbiddenError` and no row stays. The read rule does not limit `create`; the returned row follows §3.4, also when the caller could not read it back.
- **4.3** `update` and `remove` first look for the stored row as `get` would: a record the read rule does not admit (§3.1, §3.2; a type that is not readable included) is `NotFoundError`, exactly like a missing one. Then, in this order:
  1. `update.allow` (for `remove`: `delete.allow`) not `true`, or its `when` false on the **stored** row or not compilable → `ForbiddenError`;
  2. `ValidationError` (records.md §6.9, §6.10), after the keys of §4.1 were dropped;
  3. a version mismatch → `ConflictError`;
  4. `update` only: `update.when` false on the **new** row (the stored row with the patch applied) → `ForbiddenError`, and the stored row stays as it was. A user can therefore not move a record out of what they may update.

  `remove` checks `delete` against the stored row only. This refines the order of records.md §6.11 and is the same order for `systemPolicy()`.
- **4.4** Conflict replies (R23). `ConflictError.current` is the stored row as `get` returns it to this caller at that moment: without `H`. §4.3 guarantees the caller may read that row.
- **4.5** A row that leaves the caller's read condition through their own `update` is still returned by that `update` (§3.4); afterwards §3.2 applies to it.

## 5. `getMany` and copies of record data

- **5.1** `store.getMany(typeId, ids): Promise<RecordRow[]>` returns the records of the type among `ids` that exist and that the caller may read (§3.1, §3.2), each without hidden fields (§3.4), in the order in which their ids first occur in `ids`. An id that is no UUID, names no record of the type, names a deleted record or one the caller may not read is skipped without a trace. At most 200 ids (`GET_MANY_IDS_MAX`); more is `{ path: 'ids', code: 'out_of_range' }`. Unknown type: `NotFoundError`. Type not readable: `[]`.
- **5.2** The copy rule (SPEC §5). Any copy of record data kept outside record storage (a search index, stored totals, a sync feed) is keyed by tenant, type id and record id. Its reader takes only ids from the copy and returns only what `getMany` of the caller's own store gives for them. No value, snippet, count or order taken from the copy reaches a caller unless it can be recomputed from the rows `getMany` returned; a match found only through a hidden field is dropped by testing the returned rows again.

## 6. `systemPolicy()` and who may use it

- **6.1** `systemPolicy()` (`@erp/records/system`, records.md §3.5) switches every rule of this document off. Only these files may import that module, by its package name or by a relative path: `packages/server/src/provision.ts`, `packages/server/src/usage-sweep.ts`, `packages/server-admin/src/procedures/export.ts`, `packages/server-admin/src/config/upgrade.ts`, `tools/perf/**`, `tools/seed/**`.
- **6.2** `system-importers.allow.json` holds exactly these six entries. `system-importers.test.ts` scans every code file (`.ts .tsx .mts .cts .js .jsx .mjs .cjs`) under `packages/*/src`, `apps/*` and `tools/**` and fails for an importer that matches no entry. Not scanned: folders named `node_modules`, `test`, `tests`, `__tests__`, `fixtures`, `dist`, `.next` and `.turbo`, and files named `*.test.*` or `*.spec.*`; tests may use `systemPolicy()` to prepare and to inspect data. The module itself is not an importer. Adding an entry is a change of this contract, not something a build step does to get a pass.

## 7. Role assignments and their cache (`@erp/permissions/server`)

- **7.1** Which roles a user holds is tenant data: `tenant.user_roles (tenant_id, user_id, role_id)` (tenancy.md §2). The sign-in library's own roles are never read. An assigned id that names no role of the configuration gives no rights: the caller drops it before §2.1.
- **7.2** `getUserRoleIds(db, userId): Promise<string[]>` reads inside `db.read` and returns the role ids of the user in the tenant of `db` in ascending order; `[]` for a user without rows and for a `userId` that is no UUID.
- **7.3** `setUserRoles(db, actor, userId, roleIds): Promise<string[]>` replaces the user's set in one `commitChange` (R33): `action` `roles.assign`, `object` `{ kind: 'user', id: userId }`, audit detail `{ before, after }` (both ascending), one event `roles.assigned` with payload `{ userId, roleIds: after }`. It returns `after`: `roleIds` without duplicates, ascending. An empty list removes every role. `ValidationError`, nothing written: `{ path: 'userId', code: 'invalid_id' }`; `{ path: 'roleIds', code: 'invalid_id' }` (an entry that is no lower-case UUID); `{ path: 'roleIds', code: 'out_of_range' }` (more than 20 different ids, `USER_ROLES_MAX`). Who may assign, and whether the roles exist, is the caller's check (the `manageMembers` grant); `authorize` of this change is empty.
- **7.4** `createRoleCache({ ttlMs = 30000, now = Date.now, maxEntries = 10000 }): RoleCache`. `cache.get(db, userId)` returns what `getUserRoleIds` returned when the entry of `(db.tenantId, userId)` was loaded. An entry is used while `now() - loadedAt < ttlMs` and loaded again otherwise. Entries of different tenants or users never mix. A failed load is not kept. When a load would exceed `maxEntries`, the entries loaded longest ago are dropped. `cache.clear()` empties it. Each call returns its own array.
- **7.5** `setUserRoles` reaches into no cache: every server process has its own, so the bound is the age of an entry. Each request takes the user's role ids from one process-wide cache with `ROLE_CACHE_TTL_MS` = 30 000 and builds its policy from them (§2). So 30 seconds after `setUserRoles` returned, every answer of the API follows the new roles, without a new sign-in (R11). The client reads `me.get` every 30 seconds and clears its data cache when `permissionsVersion` changed, so the screen follows within 60 seconds.
- **7.6** A change of a role's own rules is outside this cache: it arrives with a new configuration version, and the configuration contract keeps it within the same bound.

## 8. The permission matrix (K2)

`matrix-oracle.ts` generates the cases, at least 500: role set × action × record × field, on both storage settings. Role sets: no role, four single roles (reads everything and hides a field; own records with a read-only field; a condition on a choice field with a hidden field; everything) and three pairs of them. Actions: `get`, `list` with a filter on the field, `update` of the field, `create` with the field, `remove`. The expected result of a case comes from a reference model in that file. The model works on the `RoleDef`s with its own evaluation of conditions and uses neither `buildAccessPolicy` nor the store nor `evaluate`. The test builds the policy with `buildAccessPolicy`, runs the case through `createRecordStore`, looks at the stored row through a `systemPolicy()` store, and compares. K2 is the share of passing cases.

## 9. Frozen files

In `packages/permissions/test/contract/`. The tests are listed in `tools/contract-pending.json` until the implementing step removes its entries. `support.ts` is shared by them and frozen with them. The enforcement and matrix tests take their schema from `sampleSchema()` at run time, so `pnpm test:contract:indexed` runs them a second time with every field `indexed`.

| File | Pins | Implemented by |
| --- | --- | --- |
| `policy.test.ts` | §2 (R9) | S021 |
| `enforce-read.test.ts` | §3, §5.1 on both storage settings (R9, R10) | S022 |
| `enforce-write.test.ts` | §4 on both storage settings (R9, R10, R23, R33) | S023 |
| `matrix-oracle.ts`, `matrix.test.ts` | §8: §2 to §4 together (R9, R10, K2) | S023 |
| `system-importers.allow.json`, `system-importers.test.ts` | §6 | S023 |
| `role-cache.test.ts` | §7 (R11, R33) | S024 |

## Deviations

Appended by S027 (the integration of records and permissions). The clauses above are unchanged; these are the places where the code, as built and reviewed, reads them in a particular way.

- **§3.1, §5.1 order for `labels` and `getMany`.** For a type the caller may not read, `labels` returns `{}` and `getMany` returns `[]` before `ids` is validated, so an over-long or non-array `ids` is not refused then. This is the "before anything of the query is validated" order §3.1 gives `list`, `get` and `totals` (S022).
- **§4.2, §4.3 the new row.** Write conditions are compiled with `compileExpr` and `fieldSql` and tested in SQL on the row inside the write's own transaction. The new-row check of `create` runs after the insert and that of `update` after the writing statement, which a false check rolls back. On `update` the new row therefore also carries the new system values: `version` + 1, `updatedAt` and `updatedBy` of this write. A condition on those system fields sees them as written, not as they were before the patch (S023).
- **§4.3 locking.** `update` and `remove` find the stored row through the read rule and lock it (`for update`) in the same statement, before the action's rule is checked; the writing statement still carries the version check, so the audit's old values are exact under concurrency (S019, S023).
- Part 4 (track T04) edits clauses in place under the owner's standing consent (D11, `docs/DECISIONS.md`); every changed file has its record line there.
