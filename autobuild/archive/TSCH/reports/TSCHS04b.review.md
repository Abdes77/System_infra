# Review of TSCHS04b

## Problems found

1. **Lost update on the first save (serious, correctness).** When the tenant has no
   `tenant.schedule_settings` row yet, `select ... for update` in `setScheduleSettings` locks
   nothing. Two administrators saving at version 0 at the same time (or a save at version 0
   racing a `bindSchedule`) both passed the version check. The second `insert ... on conflict do
   update` then landed on the row the first had just inserted. It overwrote that save's rules and
   moved `version` to 2, but no `ScheduleSettingsConflictError` was thrown. The step's concurrency
   test only covered an existing row.
   - Fix in `packages/server/src/schedule/settings.ts`: after the upsert, any returned version
     other than `expectedVersion + 1` throws `ScheduleSettingsConflictError`. The throw rolls the
     transaction back, including the audit and outbox rows.
   - New test in `packages/server/test/schedule/settings.test.ts`, "of two first saves of a
     tenant without a row one wins and the other conflicts". Against the original code it fails
     (both saves were fulfilled). With the fix it passes.

2. **Small time zone check duplicated (minor, no change).** `isKnownTimeZone` in
   `packages/api-contract/src/schemas/schedule.ts` is close to `isValidTimeZone` in
   `@erp/scheduling` and `isTimeZone` in `@erp/formula` and `@erp/money`. `@erp/api-contract` depends
   on none of those packages, and adding a dependency for a three-line `Intl` check would break
   the layering. It also refuses offsets, which the others do not. I do not count it as a port
   duplicate.

## Checked, no change needed

- The limits and defaults match the source
  (`packages/settings/src/registry/scheduling.ts` at commit 5e75fe36):
  - slot_minutes: 10 to 480, step 5, default 60
  - slot_interval_minutes: 5 to 240, step 5, default 30
  - buffer_before_minutes and buffer_after_minutes: 0 to 240, step 5, defaults 0 and 30
  - min_lead_time_hours: 0 to 720, default 24
  - max_days_ahead: 1 to 180, default 14
  - max_meetings_per_day: null or 1 to 50, default null
  - custom_hours: at most 4 intervals per day, with the same refusal paths for wrong order and
    overlap; default Monday to Friday 09:00 to 16:00
- Only `setScheduleSettings` and the existing `bindSchedule` bump `version`. The test of the
  booking `for update` lock (taken with `inChange`) shows the version is left unchanged.
- The audit and outbox detail is only `{ changed: [keys] }`, so no values leak. Writes go through
  `commitChange`, and tenant access goes through `TenantDb`.
- The upsert keeps `bindings`. Defaults are filled key by key on read.
- Nothing was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed, and
  there is no UI.

## Commands run

- `pnpm verify`: "verify: ok in 810.0 s", exit 0.
- `pnpm test packages/server/test/schedule/settings.test.ts packages/api-contract`: 7 files and 100
  tests passed.
- `pnpm check:no-crm-code`: "no-crm-code ok: 957 files".
