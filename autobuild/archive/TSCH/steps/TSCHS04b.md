# TSCHS04b · Schedule settings

## Outcome

A tenant's meeting rules are stored, validated and versioned, and one zod schema serves the
server and the API contract (`autobuild/SPEC.md` Q37.33).

- `packages/api-contract/src/schemas/schedule.ts`: `scheduleRulesSchema` (zod), re-exported
  through `packages/api-contract/src/schemas/index.ts`. Fields:
  - `timeZone`: IANA, refused unless `Intl.DateTimeFormat` knows it;
  - `weekly`: per weekday `monday` … `sunday`, up to 4 intervals `{ open: 'HH:MM', close:
    'HH:MM' }`, each open before its close, no overlap;
  - `meetingMinutes`, `slotStepMinutes`, `bufferBeforeMinutes`, `bufferAfterMinutes`,
    `minLeadHours`, `maxDaysAhead`;
  - `maxPerDay`: null or a count.

  Take the limits and defaults from the keys of the same meaning in the source's
  `packages/settings/src/registry/scheduling.ts`, and say in the report which keys.
- `packages/server/src/schedule/settings.ts`:
  - `readScheduleSettings(db)` → `{ rules, version }`, with defaults filled when the row or a
    value is missing.
  - `setScheduleSettings(db, actor, rules, expectedVersion)` writes through `commitChange`
    (audit `schedule.settings.set`, only the changed keys and no other value). It is an upsert of
    `rules` and bumps `version` by one. A stale version throws
    `ScheduleSettingsConflictError` (code `schedule_settings_version`), which TSCHS09 maps to
    `CONFLICT`.
  - Only this function and `bindSchedule` bump `version` (`docs/DECISIONS.md`, "…`version` is
    bumped only by…"). Nothing else writes this row.
- Tests: `packages/server/test/schedule/settings.test.ts`. It covers the defaults; each refusal of
  the schema (zone, interval order and overlap, limits); the version conflict; that a booking's
  `for update` lock of the row leaves the version unchanged (take the lock with `inChange`); and
  the audit row.

Reuse before port (builder rule 15): anything you drop because main has it gets a line
`TSCHS04b: reuse existing <thing> instead of port` in `docs/DECISIONS.md`.

## Read

- `autobuild/SPEC.md` Q37.33; source `packages/settings/src/registry/scheduling.ts`
- `packages/api-contract/src/schemas/index.ts`, `schemas/config.ts` lines 1–40 (the shape)
- `packages/server/src/schedule/binding.ts`, `packages/server/test/schedule/support.ts` (TSCHS04a)

## Owns

- `packages/api-contract/src/schemas/schedule.ts` (new), `schemas/index.ts` (one line)
- `packages/server/src/schedule/settings.ts`, `packages/server/test/schedule/settings.test.ts` (new)

## Do not change

- Every frozen file; TSCHS04a's tests; `e2e/**`.

## Interfaces

- Provides `scheduleRulesSchema`, `readScheduleSettings`, `setScheduleSettings` to TSCHS05 and TSCHS09.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/settings.test.ts packages/api-contract` passes
- `pnpm check:no-crm-code` passes

## Out of scope

- Mapping the rules onto `@erp/scheduling` (TSCHS05); the procedures (TSCHS09).

## For the reviewer

Check the limits against the source and that only the administrator's writes bump `version`.
A duplicate of existing code is a MUST finding.
