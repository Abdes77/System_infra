# TUI02S12a · "Who can see this?": the list of people for one record

**A part of TUI02S11a since 31 December 2026**, no step of its own: `autobuild/steps/TUI02S11a.md` says how the parts are joined and what the code has changed since, and there is one report, `autobuild/reports/TUI02S11a.md`. All else below holds as it stands.

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S12a.md`, with the line `Verify: GitHub` (section 8, "The full verify runs on GitHub").

## Outcome

On the access page an admin sees for one record who can see it, through which role and under which condition in words, and opens the whole answer for one person (QU02.8). The page is reached by address here; TUI02S12b brings the button on the record.

## Read

- autobuild/steps/TUI02-DESIGN.md (sections 3 to 6); packages/api-contract/src/contract/access.ts (`viewers`, TUI02S10)
- apps/client/src/screens/settings.access-explain.tsx, apps/client/src/views/access/** and apps/client/test/access-explain-page.test.tsx (TUI02S11); apps/client/src/views/settings/staff-access.tsx ("Load more"), apps/client/src/views/settings/parts/PageFrame.tsx (`PageStateView`)

## Owns

- apps/client/src/screens/settings.access-explain.tsx, apps/client/src/views/access/Viewers.tsx (new), apps/client/test/access-viewers.test.tsx (new)
- e2e/access-explain.spec.ts, e2e/a11y/access.spec.ts (added cases), e2e/access-rules.spec.ts (the waiting for new roles below); en.json (`access:viewers.*`), ar-XB.json generated

## Interfaces

- With `type` and `record` in the address and no `member` the page shows "Who can see this record?" with the record's name (`records.labels`), then the members from `access.viewers`, 20 at a time with "Load more": "Can see it" with the roles, and with "through several roles together" where `visible` is true and `roleIds` is empty, "Cannot see it", "Depends on something you cannot see". Above the list, for each role that gives it, its reading rule in words once (from `access.explain` of the first member who has it).
- A person opens TUI02S11's view with the record; back returns to the same place in the list. The list says nothing about people it does not hold: no total, no "and others".
- A page may hold fewer than 20 members, even none, and still have a `nextCursor` (somebody left meanwhile): "Load more" follows `nextCursor` alone, and the list is empty only without members and without a cursor. `limit` is not sent; 20 is the default.

## Screens

- Look: list and settings page (section 1 of the design file). States: loading, more loading, error with "Try again", nobody but the admin, the record gone or not visible: the one sentence of TUI02S11. No permission: `NotFound`, no call.
- Phone: name above verdict and roles. Screen reader: the list is a table with a caption that holds the record's name; new rows are announced.
- Browser test (added to `e2e/access-explain.spec.ts`): by address for a deal of unit North: the member of North can see it through their role, the member of South cannot; one of them is opened and the condition read in words. Use `roleSetup` and `ok` of `e2e/unit-field.ts`. One call of `access.viewers` keeps the roles and units of every member of `nordic` for 30 s, and the a11y scan may just have made one: the test asks `access.viewers` with `expect.poll` (35 s) until the members of North and South have their new roles and units. `access-rules.spec.ts` runs next: there the last test asks `me.get` of `sales@` with `expect.poll` (35 s) for the new role before it opens the builder, and the field editor's test does the same for the unit of `branch@` with a company it makes and removes through the API. a11y: the list. Picture `who-can-see`.

## Blocks first

A coded part of the coded page of TUI02S11. The block `list` reads records through the record store; this list holds members with a verdict from `access.viewers`, which it can only read as a module view (TBLK2 and TBLK5, not in main). The report has the line `NOT FROM BLOCKS: /settings/access-explain, list of people: its rows are answers of access.viewers, no records; list over a module view comes with part 60`.

## Done when

- `pnpm test apps/client/test` passes, with cases for `visible` true, false and null, `visible` true without roles, a short page and an empty page with a cursor, no role, several roles, two pages, a member who left between two pages, a refused call, a hidden name of the record; no text holds a UUID
- "Load more" answered `VALIDATION` `invalid_cursor` (path `cursor`): the page reads the list again from its first page, once, and shows no error; a second refusal in a row, or any other refusal, is shown as an error with "Try again". A case for each (order 644 of the board)
- `pnpm test:e2e e2e/access-explain.spec.ts e2e/access-rules.spec.ts e2e/a11y/access.spec.ts` passes with the picture; `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 2.5` pass (the list is in the page's chunk: this step adds nothing to the first load)
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- The button on a record (TUI02S12b); the server.

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
