No changes needed.

Reviewed on: opus at high (claude-opus-5-6; high is the effort the plan sets for this step, the session does not show its own effort)

# TUI10S06c review: a control that leads nowhere is not drawn

Nothing outside this report was changed, so by the gate note there is no verify of the review: the builder's log holds. `node autobuild/steps/tui10-checks.mjs verified TUI10S06c`, run after the planted faults were taken out again: `.tmp/TUI10S06c-verify.log is of the code as it is now: exit 0 in 2517 s`.

No frozen contract file and no path the step may not change is in the diff. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was read, against the brief

- `contract.ts`, `Boundary.tsx`, `BlockTree.tsx`: one optional member, passed on only when given. `BlockTree` reads own members of `on`, and `emit` reads the same way, so a control that is drawn also runs. The only other place that draws a `BlockBoundary` is the builder's canvas (`packages/builder/src/puck/config.tsx`); it gives no `leads` and stays as it was.
- List: `create` stands only in `canCreate`, beside the right; Import and the filter do not hang on it. A plain row has no tab stop, handler, pointer or hover colour. When no column head is a stop either, the table is one, inside the container that scrolls.
- Detail: one constant `canEdit` above the row of buttons, with the comment about "Delete". The row goes when there is no PDF button either.
- Board: a card that is neither movable nor bound has no role, stop or handler, and its column becomes the stop. A movable one keeps dnd-kit's attributes and keys.
- Calendar: a plain entry is a `div` with the same words and look; `dayCell` finds it by its `data-slot`. The week grid that scrolls keeps its focusable day. The menu and the text for a screen reader no longer name opening.
- `answer-screen.test.tsx`: only the samples on the page side got an `on`; the expected buttons are the same.
- Interface 5: the conditions stand in `canCreate` and `canEdit`, as the brief asks for track TUI09. In TUI09's branch the list's `CreateButton` hangs on `canCreate`; its detail view was not compared.

## Planted faults

Eighteen, one at a time, each put back before the next; run with `packages/blocks/test/leads.test.tsx` and `packages/runtime/test/render/leads.test.tsx` (55 tests). Every one went red (failed tests in brackets):

- `leads` ignored: list `create` (3), list `rowClick` (4), detail (3), board (5), calendar `open` (15), calendar `create` (4)
- absent read as no: list `create` (1), list `rowClick` (1), detail (1), board (2), calendar `open` (2), calendar `create` (1)
- `leads` read through the prototype (4)
- the drag keys of a card gone (1); its role and tab stop gone when it is movable and unbound (1)
- `closest('button')` left as it was (2)
- the menu's "Open" left (2)
- the arrow keys of the calendar gone where `create` is unbound (1)

## Commands run

- `tui10-checks.mjs beside <the paths of the brief>`: exit 0, 37 files, 501 tests; typecheck, lint and check passed.
- The four files the report names for the server's refusals: exit 0, 41 tests.
- `pnpm test:e2e` with the five specs of the brief, alone: exit 0, 19 passed (3.6m).
- `tui10-checks.mjs shell TUI10S06c`: exit 0, first load 322.51 kB (321.27 at the start), the figure in the report.

Not repeated: the look at the running app at 1440 and 390 px. That rests on the builder's `Seen:` lines.

## Noted, not changed

- Low, read in the code and not tried in a browser: a movable entry whose `open` is unbound opens its menu by a click. A second click on the entry closes the menu by its loss of focus and then opens it again, so it does not close it. Escape, Tab and a click elsewhere do. The brief does not ask for this click; the builder lists it as a deviation, and by touch there is no other way to the menu, so it stands.
- The deviations and the finding about the short text "Move entry" are sound: the catalog is protected in this step, and the long text names opening.
