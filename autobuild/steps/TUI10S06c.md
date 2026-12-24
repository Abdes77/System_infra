# TUI10S06c · A control that leads nowhere is not drawn

Depends on: TUI10S06b. Requirements: QU10.2 of `autobuild/SPEC.md`.

## Gate note

`pnpm verify` takes longer than the gate's 1,000 s here, so the gate runs `node autobuild/steps/tui10-checks.mjs verified TUI10S06c`, the report's lines, and the step's tests with typecheck, lint and check beside them (`autobuild/COORDINATION.md` section 7).
Work in this order: the step's tests, `node autobuild/steps/tui10-checks.mjs beside <its paths>`, the other checks under "Done when", the report, and last one full verify (`pg_ctlcluster 16 main start` first): `node autobuild/steps/tui10-checks.mjs start TUI10S06c verify`, then `node autobuild/steps/tui10-checks.mjs wait TUI10S06c verify` until it prints the exit code. Put `Verify: exit 0 in <n> s` into the report. The log counts only for the code it ran on; after a green verify on an unchanged tree you run nothing again.
Red: repair the cause and start again. When every red file is untouched by this step and green alone (`pnpm test <file>`), write each with its error under `Finding:` and run the same verify in parts, `node autobuild/steps/tui10-checks.mjs start TUI10S06c parts` (typecheck, lint, check, then the tests in thirds, one after the other; all must exit 0; line `Verify: exit 0 in <n> s (parts)`). Three runs at most, then `STATUS: BLOCKED`.
**Reviewer:** changed nothing outside `autobuild/` and `docs/`: no verify, the builder's log holds. Changed code: one run with the kind `review-verify` (or `review-parts` by the same rule) and its `Verify:` line in `TUI10S06c.review.md`.
A full verify, a browser run, a seed and a KPI run each run alone: they share the database, the ports and the time limits. No limit is raised for a loaded machine.

## Outcome

Since S06b a list, a board, a calendar or a detail view arrives without the action whose page the person does not get. Its control is then not drawn: no "New record", no "Edit", no row, card or entry that looks as if it could be opened. Bound events look and work as today. By design part 19, 2.31: "a button … the member lacks is not shown". Not greyed and without a hint: that would tell of a page that is not theirs (QU10.2).

## Read

- autobuild/SPEC.md: "Requirements" (QU10.2), "Rules for every step"; autobuild/reports/TUI10S06b.md, its `Hand over:`
- packages/runtime/src/render/BlockTree.tsx; packages/blocks/src/{Boundary.tsx,contract.ts}
- packages/blocks/src/blocks/list/Component.tsx (toolbar, `TableRow`), board/Component.tsx (`Card`), calendar/Component.tsx (the entry, `dayCell`, the entry's menu), detail/Component.tsx (the button "Edit")
- packages/runtime/test/render/{helpers.tsx,answer-screen.test.tsx}; packages/blocks/test/{list,board,calendar}/helpers.tsx; docs/BLOCKS.md, "events"

## Owns

- packages/blocks/src/{contract.ts,Boundary.tsx} (one optional member), packages/runtime/src/render/BlockTree.tsx (passing it)
- the four `Component.tsx` above, of `detail` only the condition of "Edit"
- packages/blocks/test/leads.test.tsx, packages/runtime/test/render/leads.test.tsx (new); packages/runtime/test/render/answer-screen.test.tsx (the samples' `on`, see "Tests that change"); docs/BLOCKS.md (the lines on events)

## Do not change

What the step's `protect` list holds. Above all: the block `form` and the look of `detail` (TUI09), `packages/config`, existing browser specs, the builder, the frozen contract tests, the shell, the navigation and the tokens (TUI01).

## Interfaces

1. **One mechanism:** `BlockProps` and `BlockBoundaryProps` gain `leads?(event: string): boolean`, "whether an action is bound to this event of the node". `BlockTree` gives it from `node.on` (own members only); `BlockBoundary` passes it on. **Absent means yes**, so the builder's canvas and every test that draws a block through `BlockBoundary` alone stay as they are. A block asks `leads`, never the pages, the features or a right: the server has decided (S06b).
2. What each block does when `leads(event)` is false:

| Block | Event | Then |
| --- | --- | --- |
| list | `create` | no "New record"; Import and the filter stay |
| list | `rowClick` | the row is a plain row: no pointer, no tab stop, no click or Enter |
| detail | `edit` | no "Edit"; no empty row of buttons when there is no PDF button either |
| board | `cardClick` | a card that cannot be moved is no button and no tab stop; one that can be moved keeps the role, the tab stop and its drag keys, and a click or Enter opens nothing |
| calendar | `open` | an entry that cannot be moved is no button, with the same words and look but for hover and focus; one that can be moved stays a button with its menu, which then has only "Move to…" |
| calendar | `create` | a click or Enter on a day does nothing; the days keep their focus and the arrow keys |

   `button` needs nothing: S06b removes it, and one stored without an action stays as today. `form` needs nothing: without `saved` it stays with its message, without `cancelled` it resets. A right the block already asks (`access.create.allow`, `access.update.allow`) is asked as before; `leads` is a second condition beside it.
   A column or table that scrolls stays reachable by keyboard when nothing in it is a tab stop any more (axe `scrollable-region-focusable`; the pattern is in packages/blocks/test/board/keyboard-scroll.test.ts).
3. An entry of the calendar that is no button must not make a click on it count as a click on the empty day: `dayCell` finds entries by `closest('button')`; let it find `button, [data-slot="calendar-entry"]`.
4. This also holds for a control a builder never bound: it did nothing until now and is no longer drawn. In the gallery (e2e/fixtures/gallery) that is the lists of the pages `x_actions` and `x_rows`; in templates/crm it is the "My open tasks" list of the dashboard, whose "New record" is bound to nothing and so goes: say it under `Seen:`. Every other event templates/crm shows is bound.
5. **Beside track TUI09**, which changes the same two blocks on its own branch (read only, take nothing: `git show origin/claude/final-build-tui09:packages/blocks/src/blocks/list/Component.tsx`, the same for `blocks/detail/Component.tsx`, `blocks/detail/Actions.tsx`, `blocks/list/CreateButton.tsx`). Your condition stands beside theirs, never through it: in the list only in the one constant `canCreate`, which their `CreateButton` (setting `createLabel`) hangs on; in the detail view in one constant `canEdit` above the row of buttons, because they move that row to `Actions.tsx`. Their button "Delete" (`showDelete`) leads to no page, so an unbound `deleted` never hides it: say so in the comment at `canEdit`. No new setting; nothing in `screen-refs.ts`.
6. **Not drawn is also not reachable:** no tab stop, no key, no link or address the block builds leads to what the control did. This is only what a person sees: the server's refusal stays the guard, and no check on the server is taken away or moved.
- **Tests that change:** answer-screen.test.tsx, "offers no way to change a record …": its control on a page draws a list, a calendar and a detail view without `on` and expects "New record" and "Edit". Give these samples an `on` with `openDrawer` for the page side; the expected buttons stay as they are. Each such change stands in the report with its reason. Any other red test: read why; the code is wrong until proven otherwise.

## Done when

- `node autobuild/steps/tui10-checks.mjs beside packages/blocks/test/list packages/blocks/test/board packages/blocks/test/calendar packages/blocks/test/form packages/blocks/test/leads.test.tsx packages/blocks/test/standard.test.ts packages/runtime/test/render packages/runtime/test/nav` exits 0, with the cases named here
- packages/blocks/test/leads.test.tsx: each row of the table with `leads` true, false and absent; by mouse and by keyboard (Tab does not stop at a plain row, card or entry; Space still lifts a movable card; the arrow keys still move the day); a person without the right to create or update sees no button in any of the three; a click on an entry that is no button does not create; for each control not drawn, no element with an `href`, a tab stop or a key handler is left that calls `emit` with its event (press Tab through the whole block, then Enter and Space at each stop)
- the server still refuses, whatever the screen draws: name in the report the existing tests that refuse `record.create` and `record.update` to a person without the right, and run them
- packages/runtime/test/render/leads.test.tsx: a page through `BlockTree`: a node with `on`, without, with one event of two, with an event named like a member of `Object.prototype`; the screen of the assistant (`AnswerScreen`) offers what it offered
- `pnpm test:e2e e2e/crm.spec.ts e2e/blocks-form.spec.ts e2e/blocks-actions.spec.ts e2e/builder-roles.spec.ts e2e/a11y/client.spec.ts` exits 0 with no spec changed; run it alone, not beside the verify
- `Seen:` says what you looked at in the running app at 1440 and 390 px (`pnpm dev:stack --target e2e`, first `node tools/e2e/reset.mjs`; the gallery page `x_actions` for the unbound list, a bound list and board beside it), and that the plain rows do not look broken; stop the stack
- `node autobuild/steps/tui10-checks.mjs shell TUI10S06c` exits 0 and its figure stands under `Shell:`
- the report has the lines `Shell:`, `Seen:`
- **For the reviewer:** the diff, and for each row of the table the code beside the test. Plant, one at a time, and see a test go red: `leads` ignored in each of the four blocks; absent read as no; `leads` read through the prototype; the drag keys of a card gone with its role; `closest` left as it is; the menu's "Open" left; the arrow keys of the calendar gone. `Reviewed on: <model> at <effort>`
- last: the full verify of the gate note, its `Verify:` line in the report

## Out of scope

- a warning in the builder about an event that is not bound; the text of an empty list; the look of `detail` and `form` (TUI09); which pages a person gets (S06b)

## Rules that hold in every step

Git only to read; never `autobuild/ab.mjs`, `playwright install` or another agent. No limit raised, no test skipped, retried or loosened; no `autobuild/UI_DEFERRED.md` row. Look for existing code first (`autobuild/RULES.md` 14, 15). Data only through the hooks of `@erp/blocks`; no right worked out on the screen; what a person may not see is not named, not counted, not hinted at; an error's text comes from the catalog by its code, never from the server's message.
Texts in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; `start/end`; colours from tokens; controls 36 px, on the phone 44 px; sizes from the SPEC's table "Sizes, read from the mock-ups"; `import()` for heavy parts. fast-check 5: every `fc.assert` is awaited or returned. A procedure proven missing or wrong and not named here: write the proof in the report under `Defect:`, do not build around it.
Report `autobuild/reports/TUI10S06c.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each entry `Finding:`, `Defect:`, `Seen:`, `Shell:`, `Deviation:` on one line of its own, so that later steps can grep it. Every default you take: one line `- TUI10S06c: ...` in `docs/DECISIONS.md` under "Final build, track TUI10" (make the heading at the end if it is missing; the file is 3 MB, find it with `grep -n`). Stop every server you started.
