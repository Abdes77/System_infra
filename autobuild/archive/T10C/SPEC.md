# Spec of track T10C: the calendar block and form defaults

Part 10 of `docs/plan/BUILD_ORDER.md`, the generic blocks of work group M1 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-10.md` (sections 2.28, 2.29, 4.4, 5
"T10C", 9); it holds the exact names and this spec points at them. Step ids are `T10CS01` to
`T10CS08`. No migration, no online step. Branch `claude/final-build-t10c`. Needs: nothing; it
starts on `main` as it is (the MVP and track T00).

Words: a *source* is one record type with the date field the calendar places its records by. An
*entry* is one record shown in the calendar. The *visible range* is the days the current view
shows.

## Where the track starts

- Ten standard blocks in `packages/blocks/src/blocks/`; blocks read data only through
  `useRecords`, `useAction` and the other hooks of `packages/blocks/src/hooks.ts`.
- Block `form` (`packages/blocks/src/blocks/form/`) creates and edits records; it cannot start
  with values from the page.
- Events bind to the five actions; an operand `{ field: name }` reads a member of the event's
  payload (`packages/runtime/src/actions.ts`).
- `docs/BLOCKS.md` says how a block is added, tested and shown on the gallery page.

## Requirements

- **Q10.60 Form defaults.** Block `form` gains the optional setting `defaults` as design 4.4;
  applied on `create` to fields without a value; `{ value }`, `{ var }` (page parameters and
  variables) and `{ field }` (the payload that opened the page, where the runtime gives one); a
  value that does not fit the field's type is ignored; no settings version change; old settings
  load unchanged.
- **Q10.61 Calendar model.** `packages/blocks/src/blocks/calendar/model.ts` (pure): the visible
  range of month, week and agenda views; the first day of the week (`weekStart`; `locale` uses
  `Intl.Locale.prototype.getWeekInfo` where present, else Monday); placement of entries over
  several days; default lengths (one hour, one day); a move keeps the length; dates never shift
  with the time zone, date-times show in the browser's zone. Tests include a daylight-saving
  change and a leap day.
- **Q10.62 Calendar block.** Type `calendar`, feature `calendar.view` (new key, off), version 1,
  the settings of design 4.4 with up to three sources, events `open` and `create` with the
  payloads of the design; registered in `standard.ts`; described in `docs/BLOCKS.md` and on the
  gallery page. Data per source through `useRecords` with the range filter and sort of the
  design, up to five pages of 200; "+n more" beyond.
- **Q10.63 Moving entries.** With `allowMove`, drag to a day or a time slot, or Enter on an entry
  then "Move to…" with a date or date-time input; the change through
  `useAction().updateRecord` with the record's version; a conflict shows the message and
  refetches; a refusal shows the store's message; no move for a record the person may not
  update (the server refuses; the block shows it).
- **Q10.64 Accessible and mirrored.** `role="grid"` with arrow keys between days, Home and End,
  Page Up and Page Down between months; every entry reachable by keyboard; texts from the
  catalog namespace `calendar`; logical directions only; correct in `ar-XB`.
- **Q10.65 Print.** `print()` of the block gives an agenda table of the loaded entries (the MVP's
  print path).
- **Q10.66 Browser proof.** `e2e/blocks-calendar.spec.ts` (month and week views, an entry opened
  by its event, a drag and a keyboard move saved, a conflict, `create` opening a drawer whose
  form starts with the date through `defaults`) and `e2e/a11y/calendar.spec.ts` pass;
  `minPassed` raised.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K6 shell | not worse (the component is loaded on demand) | `pnpm kpi:k6 --gate` |
| KC1 month view with 500 entries, first render | at most 200 ms in the component test | `pnpm test packages/blocks/test/calendar/component.test.tsx` |
| K1, K2 | unchanged (no server change) | `pnpm accept:run --only kpi:k1,kpi:k2` |

## What changes for people using the app

With `calendar.view` on and a `calendar` block on a page: records shown by date in month, week
or agenda view, opened by a click, moved by dragging or by keyboard. Forms opened from a page can
start with values from that page. Nothing changes otherwise.

## Frozen clauses changed

None.

## Out of scope

Recurring entries, invitations, time zones per entry, resource views, external calendar sync
(iCal), the CRM's calendar page (T10D).

## Decisions taken by default

- Default view `month`; at most three sources; colours by a choice field's option order from the
  chart palette.
- An entry without an end field lasts one hour (date-time) or one day (date).
- A drag to a day in month view keeps the time of day of a date-time entry.
- `defaults` never overwrite a value the form already has.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T10CS01 | Form defaults | build | `defaults` in `form/settings.ts` and `Component.tsx`; `packages/blocks/test/form-defaults.test.tsx`. Proven by the test | sonnet, high | opus, medium | Q10.60 |
| T10CS02 | Calendar model | build | `calendar/model.ts`; `packages/blocks/test/calendar/model.test.ts`. Proven by the test | opus, high | opus, medium | Q10.61 |
| T10CS03 | Calendar block | build | `calendar/{definition,settings,Component}.tsx`; feature key; registration; `docs/BLOCKS.md`; gallery entry; `packages/blocks/test/calendar/component.test.tsx`. Proven by the test | opus, high | opus, medium | Q10.62 |
| T10CS04 | Moving entries | build | drag and `MoveDialog.tsx`; `packages/blocks/test/calendar/move.test.tsx`. Proven by the test | opus, high | opus, medium | Q10.63 |
| T10CS05 | Keyboard, texts, print | build | grid keyboard model; catalog `calendar`; `pnpm i18n:test-language`; `print()`; tests. Proven by `pnpm verify` | sonnet, high | opus, medium | Q10.64, Q10.65 |
| T10CS06 | Browser suites | test | `e2e/blocks-calendar.spec.ts`, `e2e/a11y/calendar.spec.ts`; `minPassed` raised. Proven by `pnpm test:e2e` | opus, medium | opus, medium | Q10.66 |
| T10CS07 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k6 --strict`; `pnpm accept:run --only kpi:k1,kpi:k2`; `node tools/accept/run.mjs --floor`; KC1; the latest run of GitHub job `e2e` read | opus, medium | opus, medium | all |
| T10CS08 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (block list), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T10CS01 and T10CS02 first, in any order. T10CS03 after T10CS02; T10CS04
after T10CS03; T10CS05 after T10CS04. T10CS06 after T10CS01 and T10CS05. T10CS07, T10CS08 last,
in that order.
