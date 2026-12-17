# TSCHS04 · Binding by keys (shared), schedule settings and the schedule's system store

## Outcome

The schedule finds its booking type by keys once and from then on only by ids, keeps a tenant's
meeting rules, and has one file that may write bookings as the system (Calendly deliveries,
TSCH2's AI). Design `docs/design/part-37.md` M3, 6; `autobuild/SPEC.md` Q37.33, Q37.34. Four parts:

1. **Reuse the inbox's binding, do not copy it** (`docs/DECISIONS.md`, "TSCH (plan): reuse
   existing inbox binding-by-keys…"). Move the generic part of
   `packages/server/src/inbox/binding.ts` (resolve type and field keys against a `SchemaView`
   with a rules map, the reference-target check, parse of a stored binding, stale keys,
   `publishedSchema`) and the type-restricting store wrapper of `inbox/records.ts` (every method
   refuses an unbound type id before the inner store sees it, queries copied with the checked id)
   into `packages/server/src/binding/by-keys.ts`, generic over the type keys and rules and with
   the issue-code prefix as a parameter. `inbox/binding.ts` and `inbox/records.ts` keep every
   export, constant, name, error code and behaviour and only delegate (keep `INBOX_FIELD_KEYS`
   where it is: TINB3 and TINB4 add keys there). `by-keys.ts` never imports
   `@erp/records/system`. The inbox's tests `packages/server/test/inbox/binding.test.ts` and
   `records.test.ts` are protected and must pass unchanged.
2. **Schedule binding** `packages/server/src/schedule/binding.ts` on `by-keys.ts`:
   `SCHEDULE_TYPE_KEYS = ['schedule_booking']`, `SCHEDULE_FIELD_KEYS` (the eleven fields of
   TSCHS02 with their types), `resolveScheduleBinding(schema)`, `readScheduleBinding(db,
   schema?)` (reads `tenant.schedule_settings.bindings`; `schedule_binding_stale` with its keys),
   `bindSchedule(db, actor, schema)` through `commitChange` (audit action
   `schedule.settings.bind`, upsert of the one row, `version + 1`); issue codes
   `schedule_type_missing`, `schedule_field_missing`, `schedule_field_type`,
   `schedule_binding_stale`.
3. **Settings** `packages/server/src/schedule/settings.ts`: `scheduleRulesSchema` (zod, in
   `packages/api-contract/src/schemas/schedule.ts` so TSCHS09's contract and the server share one
   schema): `timeZone` (IANA, refused unless `Intl` knows it), `weekly` (per weekday `monday` …
   `sunday` up to 4 intervals `{ open: 'HH:MM', close: 'HH:MM' }`, open before close, no
   overlap), `meetingMinutes`, `slotStepMinutes`, `bufferBeforeMinutes`, `bufferAfterMinutes`,
   `minLeadHours`, `maxDaysAhead`, `maxPerDay` (null or a count): limits and defaults ported from
   the source's `packages/settings/src/registry/scheduling.ts` keys of the same meaning (record
   in the report which). `readScheduleSettings(db)` → the rules with defaults filled;
   `setScheduleSettings(db, actor, input, expectedVersion)` through `commitChange` (audit
   `schedule.settings.set`; a stale version is `CONFLICT`). (Mapping the values onto `@erp/scheduling`'s
   rules is TSCHS05's.)
4. **System store** `packages/server/src/schedule/records.ts`: `scheduleRecords(tenantId, options)`
   → `{ store, bindings }`, built as `inboxRecords` (opens `getTenantDb(tenantId)` itself,
   `systemPolicy()`, actor `{ userId: null, staffId: null, requestId: 'schedule' }`), restricted
   with the wrapper of `by-keys.ts` to the bound booking type id;
   `ScheduleBindingError` (`schedule_not_bound`, `schedule_binding_stale`) and
   `ScheduleTypeNotBoundError`. It is the only schedule file that imports `@erp/records/system`.
   Adding it is a frozen contract change: add `packages/server/src/schedule/records.ts` to
   `docs/contracts/permissions.md` §6.1, to
   `packages/permissions/test/contract/system-importers.allow.json` and to the exact list of
   `system-importers.test.ts` (its title's count follows); then `pnpm contract:record` and the
   record lines at the end of `docs/DECISIONS.md` (`docs/HOWTO.md` "How to change a frozen
   contract"; clause `permissions.md §6.1`; reason: Calendly deliveries and the AI of TSCH2 write
   bookings as the system, as the inbox's jobs do; review `autobuild/reports/TSCHS04.review.md`).

Also: feature keys `schedule.core` and `schedule.calendly` in `packages/config/src/features.ts`
(off; `docs/HOWTO.md` "Add a feature key"). Tests under `packages/server/test/schedule/`:
`support.ts` (a tenant on the CRM template, published and bound; import `grantFeatures`,
`inChange`, `unique` from `../inbox/support.ts` instead of copying them), `binding.test.ts`
(each issue code with its key, a renamed label binds the same ids, a removed field is stale, the
reference-free rules), `settings.test.ts` (defaults, each refusal, version conflict, the audit
row) and `records.test.ts` (the store refuses any other type id for every method, a stale
binding gives no store).

Reuse before port (builder rule 15): reuse what main has; port only what is missing; each
dropped piece gets a line `TSCHS04: reuse existing <thing> instead of port` in `docs/DECISIONS.md`.

## Read

- `autobuild/SPEC.md` Q37.33, Q37.34; `docs/HOWTO.md` "How to change a frozen contract", "Add a feature key"
- `packages/server/src/inbox/binding.ts`, `packages/server/src/inbox/records.ts` (whole)
- `packages/server/test/inbox/support.ts` lines 1–140; `packages/permissions/test/contract/system-importers.test.ts` lines 40–80
- `docs/contracts/permissions.md` §6.1 (line 80); source `packages/settings/src/registry/scheduling.ts`

## Owns

- `packages/server/src/binding/by-keys.ts` (new); `packages/server/src/inbox/binding.ts`, `inbox/records.ts` (delegation only)
- `packages/server/src/schedule/{binding,settings,records}.ts`, `packages/api-contract/src/schemas/schedule.ts` (new)
- `packages/server/test/schedule/{support,binding.test,settings.test,records.test}.ts` (new)
- `packages/config/src/features.ts` (two keys)
- The frozen clause: `docs/contracts/permissions.md` §6.1 (one path), `packages/permissions/test/contract/system-importers.allow.json`, `system-importers.test.ts` (the expected list and count only), `tools/contract-frozen.json` (by `pnpm contract:record`), `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/test/inbox/binding.test.ts`, `records.test.ts` (they prove the inbox is unchanged)
- Every other frozen file (`docs/contracts/records.md`, `configuration.md`, `tenancy.md`, the other `packages/*/test/contract/**`); `e2e/**`

## Interfaces

- Provides `bindSchedule`, `readScheduleBinding`, `SCHEDULE_FIELD_KEYS`, `readScheduleSettings`,
  `setScheduleSettings`, `scheduleRecords`, `scheduleRulesSchema` to TSCHS05,
  TSCHS07, TSCHS08, TSCHS09.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/binding.test.ts packages/server/test/schedule/settings.test.ts packages/server/test/schedule/records.test.ts packages/server/test/inbox/binding.test.ts packages/server/test/inbox/records.test.ts` passes
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts` passes; `node tools/checks/frozen.mjs` exits 0 and `docs/DECISIONS.md` ends with the record lines
- exactly one file under `packages/server/src/schedule` and `packages/server/src/binding` names `@erp/records/system`
- `pnpm check:no-crm-code` and `pnpm check:imports` pass

## Out of scope

- Slots and booking (TSCHS05); the procedures that call these (TSCHS09).

## For the reviewer (independent: you did not see the work)

This changes permissions (a new importer of the policy that switches them off), a frozen contract
and the inbox's binding code. Check: `schedule/records.ts` is the only schedule importer and its
store cannot reach any other type id (also not through `getMany`, `labels`, `history` or a query
object); the binding can never point a write at a type the tenant did not bind; the inbox's
behaviour and exports are unchanged; `by-keys.ts` does not import the system policy. A duplicate
of existing code is a MUST finding. List each changed frozen file by its full path in your
report. Do not read `autobuild/reports/TSCHS04.md` before you have formed your own findings. Then
append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TSCH | TSCHS04 | independent review of permissions.md §6.1 (schedule/records.ts as system importer), the shared binding and the settings, done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
