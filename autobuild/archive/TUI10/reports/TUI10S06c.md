STATUS: DONE

# TUI10S06c · A control that leads nowhere is not drawn

`BlockProps` and `BlockBoundaryProps` have `leads?(event)`; `BlockTree` gives it from the node's own `on` (`Object.hasOwn`), `BlockBoundary` passes it on, absent means yes. `list`, `detail`, `board` and `calendar` ask it as a second condition beside the rights they asked before. In the list it stands in `canCreate` (and `canOpen` for the rows), in the detail view in `canEdit`, with the comment about "Delete".

Attempt 2: attempt 1 had added a text to `packages/i18n/locales`, which is protected here. That key is gone from code, test and documents; both catalog files are as they were (`git status` does not list them). Everything below was run again in attempt 2, on the code as it is now.

## Done when

- `node autobuild/steps/tui10-checks.mjs beside <the paths of the brief>`: exit 0, `Test Files 37 passed (37)`, `Tests 501 passed (501)`, `typecheck, lint, check and the tests passed`.
- `packages/blocks/test/leads.test.tsx`: each row of the table with the event bound, unbound and `leads` absent, by mouse and by keyboard. `useAll` presses Enter, Space and Escape at every tab stop of the block, then clicks every element, and the events that came out are compared. Also: no button without the right to create or update; a click on a plain entry does not create; Space lifts a movable card; the arrow keys move the day.
- `packages/runtime/test/render/leads.test.tsx`: a node with `on`, without, with an empty one, with one event of two, with `constructor`, `toString`, `hasOwnProperty`, `__proto__`; the four real blocks on a page; `AnswerScreen` offers what it offered, also with events smuggled into the document.
- The server still refuses; nothing on the server changed. Run: `pnpm test packages/records/test/write-enforcement.test.ts packages/server/test/procedures/records.test.ts packages/server/test/procedures/access-scopes.test.ts packages/server/test/offline/replay.test.ts`: 4 files, 41 tests passed. The tests that refuse:
  - `records.create`: `records.test.ts` "create: admin, sales and limited may; viewer is forbidden" (403 `FORBIDDEN`)
  - `records.update`: `replay.test.ts` "T21C 12: an update whose right was removed is refused with FORBIDDEN and nothing is written" (403)
  - both, by the condition of the rule: `access-scopes.test.ts` (creating into and moving to a sibling branch, 403) and, in the store, `write-enforcement.test.ts` "`policy.all` restricts writes like an entry of the type …" and "a write condition may use a field the same policy hides"
- `pnpm test:e2e e2e/crm.spec.ts e2e/blocks-form.spec.ts e2e/blocks-actions.spec.ts e2e/builder-roles.spec.ts e2e/a11y/client.spec.ts`, alone: exit 0, `19 passed (3.5m)`; no spec changed.
- Thirteen faults planted one at a time, each red in the two `leads` tests, the tree the same afterwards (failed tests in brackets): `leads` ignored for list rows (4), list "New record" (3), detail (3), board (5), calendar `open` (15), calendar `create` (4); absent read as no, planted in the list's rows (1); read through the prototype (4); the drag keys gone with the role (1); `closest('button')` (2); the menu's "Open" left (2); the calendar's arrow keys gone (1); the old text for screen readers (1).

Verify: exit 0 in 2517 s

Shell: 322.51 kB first load (321.27 kB at the start of the track)

Seen: how: `pnpm dev:stack --target e2e` after a reset, 1440 and 390 px, signed in as admin, pictures and a count of the stops; two items due today were added so that the calendar had entries. For the unbound board, calendar, detail view and list I took the `on` of these blocks (and, in a second round, the right to update) out of the configuration's answer in the browser, since no seeded page has them unbound. The stack is stopped.
Seen: gallery `x_actions`: the unbound list has Filter, Export and Import and no "New record"; it was empty ("No records match."), so its rows could not be judged there. `x_rows`, the other unbound list: 32 rows, no tab stop, plain cursor (counted, picture not opened).
Seen: gallery `x_list` with its row click and with it taken out: the same picture at both widths, lines and spacing kept, so plain rows do not look broken; 10 row stops against 0, cursor `pointer` against `auto`.
Seen: gallery `x_board` and `x_calendar`, bound beside unbound and not movable: the same look at 1440 px, and nothing broken at 390 px; 32 of 32 cards and 2 of 2 entries are buttons when bound, none when not. Unbound but movable, all stay buttons.
Seen: gallery `x_detail` unbound: no "Edit" and no empty row under the fields.
Seen: templates/crm, dashboard, "My open tasks": "New record" is gone, because it was bound to nothing; Export, Import and the rows that open stay.
Seen: gallery `x_list` binds only `rowClick`, so its "New record" is gone too; the brief names only `x_actions` and `x_rows`.

## Tests that changed

- `packages/runtime/test/render/answer-screen.test.tsx`, "offers no way to change a record …": the samples on the page side get an `on` with `openDrawer` (`BOUND`), because a control without an action is no longer drawn. The expected buttons are unchanged.

## Findings

Finding: for an entry that can be moved but not opened, a screen reader now hears "Move entry" (`calendar.dialog.title`) in place of the long hint, which names "open this entry". It no longer hears that Enter opens the menu or that dragging works; the button still says that it has a menu. A step that may edit the catalog could add the long text without "open"; a wording is in commit e6383357 (`calendar.instructionsMove`).
Finding: the gallery's board page is 36 px wider than the window at 1440 px once it has a fourth column ("No value"), the same bound and unbound; not looked into, not from this step.

## Deviations

Deviation: a calendar entry that can be moved but not opened opens its menu by a click too, which the brief does not say: by touch there is no other way to "Move to…". That menu does not open while the entry's move is being saved, since its only line is then off.
Deviation: `emit` in `BlockTree` reads own members of `on` only, as `leads` does, so that the two never disagree.

Existing code (rules 14, 15): nothing searched, the step is platform-specific block code. The defaults taken are in `docs/DECISIONS.md` under TUI10S06c.

Skipped: none.
