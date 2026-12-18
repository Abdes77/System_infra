# TSCHS02 review

No changes needed.

Checked:
- `templates/crm/objects/schedule_booking.json`: type id `0190f200-0000-7000-8000-000000037201`, key `schedule_booking`, name Booking/Bookings as language maps, storage `json`, rev 1, label field `title`. Eleven fields `…0000003721NN` (01 to 11) in the brief's order with `order` 10 to 110; types (text, dateTime, dateTime, choice, text, email, phone, text, longText, user, choice), `required` on title/starts_at/ends_at/status only, `indexed` on starts_at/ends_at/status/assignee/source only; option ids `held/confirmed/cancelled` and `manual/ai/calendly`, shaped like the options in `task.json`. Matches the DECISIONS line "TSCH (plan): the fields of `schedule_booking`…".
- `templates/crm/objects/roles.json`: for admin, sales and viewer the rule on the booking type is byte-for-byte equal (JSON compare) to the rule on `task` `…000000000104`, including the sales `ownerId = user.id` `when` conditions on update and delete; no `fields` map.
- No change to `navigation.json`, `pages.json`, other object files, `e2e/**` or any frozen contract file. No screen built (builder rule 16). No duplicate of existing code; template data only.
- Tests: both type lists grow by `schedule_booking` only; `crm-schedule-upgrade.test.ts` derives the pre-booking document from the real template, asserts no stack and plan issues, exactly one added record type (`schedule_booking`), eleven added fields, the tenant's own `deal` field kept, and equal rights per role with no `fields` map. The assertions are real, not mocked away.
- Ran: `pnpm test packages/config/test/templates packages/config/test/integration/crm-roles.test.ts` (4 files, 23 tests passed); `pnpm check:no-crm-code` (ok, 952 files). `pnpm verify` was not rerun because nothing was changed; the builder's report records it at exit 0.
- No copied files; `THIRD_PARTY.md` needs no row.
