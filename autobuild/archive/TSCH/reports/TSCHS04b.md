STATUS: DONE

Done when:
- `pnpm verify` exits 0: ran it, "verify: ok in 778.6 s", 896 test files passed, 32552 tests passed.
- `pnpm test packages/server/test/schedule/settings.test.ts packages/api-contract`: 7 files, 99 tests passed.
- `pnpm check:no-crm-code`: "no-crm-code ok: 957 files".

What was built:
- `packages/api-contract/src/schemas/schedule.ts` (new), exported through `schemas/index.ts` with one line. It has `scheduleRulesSchema` (strict zod object, each key defaults when missing), `isKnownTimeZone`, `WEEKDAYS`, and the interval and weekly schemas.
  - `timeZone`: refused unless `Intl.DateTimeFormat` knows it. Offsets such as `+02:00` are also refused as not IANA.
  - `weekly`: monday to sunday, at most 4 intervals a day as `HH:MM`. Each open must be before its close, and intervals must not overlap in any input order. Touching intervals are allowed.
  - The six numeric rules and `maxPerDay`, with limits and defaults taken from the source keys below.
  - `maxPerDay` is null or 1 to 50.
- `packages/server/src/schedule/settings.ts` (new):
  - `readScheduleSettings(db)` returns `{ rules, version }`. Defaults are filled key by key (an invalid stored value falls back to its own default). With no row the version is 0.
  - `setScheduleSettings(db, actor, rules, expectedVersion)` goes through `commitChange` with audit action `schedule.settings.set`. The row is locked `for update`, and a stale version throws `ScheduleSettingsConflictError` (code `schedule_settings_version`). The upsert bumps `version` by one. The audit detail is only `{ changed: [keys] }`; the outbox event has the same payload.
  - Nothing else bumps `version` apart from `bindSchedule` (already existing).
- `packages/server/test/schedule/settings.test.ts` (new): defaults; each schema refusal (zone, close before open, overlap, malformed time, 5th interval, unknown weekday, extra keys, every limit and step, maxPerDay); `ValidationError` writes nothing; save with version bump and audit of changed keys; version conflict; two concurrent saves (one wins, one conflicts); a booking-style `for update` lock taken with `inChange` leaves the version unchanged; first save of a tenant with no row.

Source keys used (`packages/settings/src/registry/scheduling.ts`) with limits and defaults:
- `slot_minutes` -> `meetingMinutes`: 10 to 480, step 5, default 60.
- `slot_interval_minutes` -> `slotStepMinutes`: 5 to 240, step 5, default 30.
- `buffer_before_minutes` -> `bufferBeforeMinutes`: 0 to 240, step 5, default 0.
- `buffer_after_minutes` -> `bufferAfterMinutes`: 0 to 240, step 5, default 30.
- `min_lead_time_hours` -> `minLeadHours`: 0 to 720, default 24.
- `max_days_ahead` -> `maxDaysAhead`: 1 to 180, default 14.
- `max_meetings_per_day` -> `maxPerDay`: null or 1 to 50, default null.
- `custom_hours` -> `weekly`: default Monday to Friday 09:00 to 16:00.

Reuse: the source's settings field registry was not ported, because main uses zod directly. A DECISIONS line records this. Nothing was searched on the npm registry, because the step is platform glue and `Intl` and zod are already there. Nothing was copied, so there is no `THIRD_PARTY.md` row.

Deviations:
- The source has no time zone key, so the default is `UTC`. This is recorded in DECISIONS.
- Schema issue codes for the refusals are readable messages (for example `unknown time zone`, `close before open`, `overlap`, `must be a multiple of 5`), and zod's own codes elsewhere.

Skipped: none. No live checks, no UI (UI_DEFERRED: none from this step; the settings screen belongs to TSCHS10 through `schedule.settings.get` and `.set`).
