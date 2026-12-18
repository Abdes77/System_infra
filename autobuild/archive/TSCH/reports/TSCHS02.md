STATUS: DONE

- `pnpm verify`: exit 0 ("verify: ok in 857.0 s", 891 test files passed).
- `pnpm test packages/config/test/templates packages/config/test/integration/crm-roles.test.ts`: 4 files, 23 tests passed.
- The plan's `node -e` check of the type and the eleven field ids: prints `ok`.
- `pnpm check:no-crm-code`: "no-crm-code ok: 952 files".

Built: `templates/crm/objects/schedule_booking.json` (type 0190f200-0000-7000-8000-000000037201, 11 fields 372101..372111 with the required, indexed and option ids of Q37.31). `roles.json`: each role's rule on the booking type is a copy of its rule on `task`, with the `when` conditions and no `fields` map. Tests: both type lists grew by `schedule_booking` (the "eight record types" title is now "nine"), and the new `crm-schedule-upgrade.test.ts` checks the upgrade plan and the equal rights.

Deviations: none. No page, navigation item or layout was added.
Skipped: none.
UI_DEFERRED: none (no screen was built).
Reuse: this step is template data only. Nothing was searched or ported.
