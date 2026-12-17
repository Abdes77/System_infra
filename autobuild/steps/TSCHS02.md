# TSCHS02 · Record type `schedule_booking` in the CRM template

## Outcome

Bookings are records people see in the generic record screens and the existing calendar block
(design `docs/design/part-37.md` M3: data people work with is records; machinery is tables). The
CRM template gains one record type with fixed ids, so every tenant on the template gets the same
ids and the schedule binds it by key (TSCHS04a). `autobuild/SPEC.md` Q37.31.

`templates/crm/objects/schedule_booking.json`, shaped like `inbox_conversation.json` (labels as
language maps `{ "en": … }`, storage `json`, `rev` 1, fields as objects of kind `field` with
`body.typeId`):

- type `0190f200-0000-7000-8000-000000037201`, key `schedule_booking`, name "Booking" /
  "Bookings", label field `title`;
- fields with the ids `0190f200-0000-7000-8000-0000003721NN` (`docs/DECISIONS.md`, line
  "TSCH (plan): the fields of `schedule_booking`…"), in this order and with `order` 10, 20, …:
  01 `title` text required; 02 `starts_at` dateTime required indexed; 03 `ends_at` dateTime
  required indexed; 04 `status` choice required indexed, options `held`, `confirmed`,
  `cancelled` (option ids are the keys); 05 `customer_name` text; 06 `customer_email` email;
  07 `customer_phone` phone; 08 `location` text; 09 `notes` longText; 10 `assignee` user indexed;
  11 `source` choice indexed, options `manual`, `ai`, `calendly`.
- `templates/crm/objects/roles.json`: each role gets on `schedule_booking` exactly the rights it
  has on `task` (`0190f200-0000-7000-8000-000000000104`): the actions with their `when`
  conditions, no `fields` map. No page, navigation item or layout (builder rule 16): leave
  `navigation.json` and `pages.json` alone.
- Tests: `packages/config/test/templates/templates.test.ts` and
  `packages/config/test/integration/crm-roles.test.ts` hold the exact list of CRM type keys; each
  grows by `schedule_booking` (the tests state the template's types, which this step changes).
  New `packages/config/test/templates/crm-schedule-upgrade.test.ts`, modelled on
  `crm-inbox-upgrade.test.ts`: `planUpgrade` from the CRM document without the booking type to
  the full one (a tenant layer with an own field on `deal`) gives no issue and the type `added`;
  the role rights on the booking type equal those on `task` for every role.

## Reuse before port

Owner rule of 15 December 2026 (builder rule 15, `autobuild/CHAIN.md` "Reuse before port"):
before writing anything, look on main (this branch) for what already does it and reuse or extend
it; port from the source only what is missing; never write a second copy. A piece you drop or
shrink because main has it gets a line at the end of `docs/DECISIONS.md`:
`TSCHS02: reuse existing <thing> instead of port` (short reason). Reviewers treat a duplicate of
existing code as a MUST finding.

## Read

- `autobuild/SPEC.md` Q37.31; `docs/HOWTO.md` "Add a record type to the CRM template"
- `templates/crm/objects/inbox_conversation.json` (shape), `templates/crm/objects/task.json`
- `templates/crm/objects/roles.json` (the `task` and `inbox_conversation` entries of each role)
- `packages/config/test/templates/crm-inbox-upgrade.test.ts` (whole), `templates.test.ts` lines 150–220, `packages/config/test/integration/crm-roles.test.ts` lines 70–100

## Owns

- `templates/crm/objects/schedule_booking.json` (new), `templates/crm/objects/roles.json` (additions)
- `packages/config/test/templates/templates.test.ts`, `packages/config/test/integration/crm-roles.test.ts` (the type lists), `packages/config/test/templates/crm-schedule-upgrade.test.ts` (new)

## Do not change

- Every frozen file; `templates/crm/objects/navigation.json`, `pages.json`, the other object files; `e2e/**`.

## Interfaces

- Provides the type and field keys TSCHS04a binds (`SCHEDULE_FIELD_KEYS`) and the role rights the
  part-37 matrix of TSCHS11 checks.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/config/test/templates packages/config/test/integration/crm-roles.test.ts` passes
- the plan's `node -e` check of the type and the eleven field ids passes
- `pnpm check:no-crm-code` passes

## Out of scope

- The binding and every server code (TSCHS04a); the matrix (TSCHS11).

## For the reviewer

Check the ids against the brief, the field types, `required` and `indexed`, the option ids, and
that every role's rights on the booking type equal its rights on `task` (also `when`
conditions), with no `fields` map. No screen, page or navigation entry may have been added.
The independent look at these rights is TSCHS12's.

A duplicate of existing code is a MUST finding: replace it with the existing code.
