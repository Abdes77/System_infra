# TSCHS04a · Shared binding by keys, the schedule's system store, feature keys

## Outcome

The schedule finds its booking type by keys once and from then on only by ids. It has one file
that may write bookings as the system (Calendly deliveries, TSCH2's AI). See design
`docs/design/part-37.md` M3 and 6, and `autobuild/SPEC.md` Q37.33 (binding) and Q37.34.

1. **Reuse the inbox's binding, do not copy it** (`docs/DECISIONS.md`, "TSCH (plan): reuse
   existing inbox binding-by-keys…" and "…become shared files…").
   - Move the generic part of `packages/server/src/inbox/binding.ts` into
     `packages/server/src/binding/by-keys.ts`: resolving type and field keys against a
     `SchemaView` with a rules map, the reference-target check, parsing a stored binding, stale
     keys, and `publishedSchema`.
   - Move the type-restricting store wrapper of `inbox/records.ts` there too: every method
     refuses an unbound type id before the inner store sees it, and query objects are copied with
     the checked id.
   - Make the module generic over the type keys and rules, with the issue-code prefix as a
     parameter. It never imports `@erp/records/system`.
   - `inbox/binding.ts` and `inbox/records.ts` keep every export, constant, name, error code,
     order and behaviour, and only delegate. Do no renames and no reordering; `INBOX_FIELD_KEYS`
     stays where it is. All of `packages/server/test/inbox` is protected and must pass unchanged.
2. **Schedule binding** `packages/server/src/schedule/binding.ts`, on `by-keys.ts`:
   - `SCHEDULE_TYPE_KEYS = ['schedule_booking']` and `SCHEDULE_FIELD_KEYS` (the eleven fields of
     TSCHS02 with their types);
   - `resolveScheduleBinding(schema)`;
   - `readScheduleBinding(db, schema?)`: reads `tenant.schedule_settings.bindings`, and reports
     `schedule_binding_stale` with its keys;
   - `bindSchedule(db, actor, schema)` through `commitChange`: audit action
     `schedule.settings.bind`, an upsert of the one row, `version + 1`;
   - issue codes `schedule_type_missing`, `schedule_field_missing`, `schedule_field_type`,
     `schedule_binding_stale`.
3. **System store** `packages/server/src/schedule/records.ts`.
   - `scheduleRecords(tenantId, options)` → `{ store, bindings }`, built as `inboxRecords`: it
     opens `getTenantDb(tenantId)` itself, uses `systemPolicy()` and the actor `{ userId: null,
     staffId: null, requestId: 'schedule' }`, and is restricted with the wrapper of `by-keys.ts`
     to the bound booking type id. Add `ScheduleBindingError` (`schedule_not_bound`,
     `schedule_binding_stale`) and `ScheduleTypeNotBoundError`. It is the only schedule file
     that imports `@erp/records/system`.
   - Adding it changes a frozen contract. Update all of these:
     - `docs/contracts/permissions.md` §6.1 (the path) and §6.2 ("seven entries" becomes eight);
     - `packages/permissions/test/contract/system-importers.allow.json`;
     - the exact list and the count in the title of `system-importers.test.ts`.
   - Then run `pnpm contract:record` and append the record lines at the end of
     `docs/DECISIONS.md` (`docs/HOWTO.md` "How to change a frozen contract"). Clause:
     `permissions.md §6.1, §6.2`. Reason: Calendly deliveries and the AI of TSCH2 write bookings
     as the system, as the inbox's jobs do. Review: `autobuild/reports/TSCHS04a.review.md`.
4. **Feature keys** `schedule.core` and `schedule.calendly` in `packages/config/src/features.ts`
   (off). Append them to the list and to the title of the features case of
   `packages/api-contract/test/contract.test.ts`.

Tests under `packages/server/test/schedule/`:
- `support.ts`: a tenant on the CRM template, published and bound. Import `grantFeatures`,
  `inChange` and `unique` from `../inbox/support.ts`; do not copy them.
- `binding.test.ts`: each issue code with its key; a renamed label binds the same ids; a removed
  field is stale.
- `records.test.ts`: the store refuses any other type id for every method, a query object
  included; a stale binding gives no store.

Reuse before port (builder rule 15): anything you drop because main has it gets a line
`TSCHS04a: reuse existing <thing> instead of port` in `docs/DECISIONS.md`.

## Read

- `autobuild/SPEC.md` Q37.33, Q37.34; `docs/HOWTO.md` "How to change a frozen contract", "Add a feature key"
- `packages/server/src/inbox/binding.ts`, `packages/server/src/inbox/records.ts` (whole)
- `packages/server/test/inbox/support.ts` lines 1–140; `packages/permissions/test/contract/system-importers.test.ts` lines 40–80
- `docs/contracts/permissions.md` lines 80–81 (§6.1, §6.2); `packages/api-contract/test/contract.test.ts` lines 125–175

## Owns

- `packages/server/src/binding/by-keys.ts` (new); `packages/server/src/inbox/binding.ts`, `inbox/records.ts` (delegation only)
- `packages/server/src/schedule/{binding,records}.ts` (new); `packages/server/test/schedule/{support,binding.test,records.test}.ts` (new)
- `packages/config/src/features.ts` (two keys), `packages/api-contract/test/contract.test.ts` (the two keys in the list and title)
- The frozen clause: `docs/contracts/permissions.md` §6.1 and §6.2, `packages/permissions/test/contract/system-importers.allow.json`, `system-importers.test.ts` (the list and count only), `tools/contract-frozen.json` (by `pnpm contract:record`), `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/test/inbox/**` (they prove the inbox is unchanged)
- The other frozen files:
  - `packages/permissions/test/contract/{matrix.test.ts, matrix-oracle.ts, enforce-read.test.ts, enforce-write.test.ts, policy.test.ts, role-cache.test.ts, support.ts}`;
  - `docs/contracts/records.md`, `configuration.md`, `tenancy.md`;
  - every other `packages/*/test/contract/**`.
- `e2e/**`.

## Interfaces

- Provides `bindSchedule`, `readScheduleBinding`, `SCHEDULE_FIELD_KEYS`, `scheduleRecords` and the
  feature keys to TSCHS04b–TSCHS09.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/binding.test.ts packages/server/test/schedule/records.test.ts packages/server/test/inbox packages/api-contract/test/contract.test.ts` passes
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts` passes; `node tools/checks/frozen.mjs` exits 0 and `docs/DECISIONS.md` ends with the record lines
- exactly one file under `packages/server/src/schedule` and `packages/server/src/binding` names `@erp/records/system`
- `pnpm check:no-crm-code` and `pnpm check:imports` pass

## Out of scope

- The settings (TSCHS04b); slots and booking (TSCHS05); procedures (TSCHS09).

## For the reviewer (independent: you did not see the work)

This changes permissions (a new importer of the policy that switches them off), a frozen contract
and the inbox's binding code. Check that:

- `schedule/records.ts` is the only schedule importer of the system policy;
- its store cannot reach any other type id, also not through `getMany`, `labels`, `history` or a
  query object;
- the binding can never point a write at a type the tenant did not bind;
- the inbox's exports, order and behaviour are unchanged;
- `by-keys.ts` does not import the system policy.

A duplicate of existing code is a MUST finding. List each changed frozen file by its full path in
your report. Do not read `autobuild/reports/TSCHS04a.md` before you have formed your own findings.
Then append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TSCH | TSCHS04a | independent review of permissions.md §6.1/§6.2 (schedule/records.ts as system importer) and the shared binding, done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
