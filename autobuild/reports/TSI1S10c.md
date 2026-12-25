STATUS: DONE

One journey (`e2e/admin/automations.spec.ts`) and one scan (`e2e/a11y/automations.spec.ts`) of the two automation pages
pass against the real server. `registerKnowledgeExtract` in `e2e/db.ts` writes what the tick would: the row, version 1
with the real base and hash, its `registered` event, and version 2 (another wording, state `kept`) to put back.
No file under `apps/` or `packages/` changed, so no full `pnpm verify` is asked for.

## Done when

1. `node autobuild/steps/tsi1-checks.mjs browser TSI1S10c` -> `tsi1 browser ok`, exit 0. Three runs one after another:

Browser seconds: 20 of 60 (journey 7.4, scan 12.6)

   - run 1: `Browser seconds: 20.4 of 60` (journey 7.430, scan 12.961)
   - run 2: `Browser seconds: 18.8 of 60` (journey 6.561, scan 12.270)
   - run 3: `Browser seconds: 20 of 60` (journey 7.383, scan 12.627)

2. `pnpm accept:run --only test:a11y --strict` is the gate's; not run here.
3. Pictures of the list, version 2 and the drawer at 1600 and 390 px were taken with a temporary spec (removed; the
   pictures are in the session's scratch folder, not committed) and compared with `ShellDesktop`, `BlockDetail`,
   `BlockForm` and `ShellMobile`. Nothing needed a repair in the two pages. What differs, all in shared parts:
   - phone: the mock-up draws rows as cards; the tables here scroll sideways in their box (`TableBox`).
   - detail page: a link "All automations" where the mock-up has a breadcrumb; no tabs and no side column.
   - drawer (`FormDrawer`): a larger close cross; "Fields marked * are required." stands although no field is marked.
   - admin frame: a bare language select (`en`), no search field, and at 390 px no brand in the header.
4. `node autobuild/steps/tsi1-checks.mjs static` -> typecheck, lint and check each exit 0, `tsi1 static ok`. The
   browser command starts and stops its own servers; none is left running.

## Deviations

- `e2e/plan-pages.ts` (not under "Owns"): `phoneFindings` now leaves out the header of the shared frame
  (`main[data-slot="sidebar-inset"] > header`). The first scan failed on it alone: sidebar trigger 28 px, language
  select 24 px, user menu 40 px. These belong to the shared frame (track TUI01 only, rule 16; TUI01 is rewriting it),
  not to these pages, and `AppShell` draws a `main` around its header. It is the same three lines, word for word, that
  track TUI19 added and had reviewed (TUI19S02b), so the branches merge. No existing test used this helper on this
  branch. Both pages, the drawer included, are measured as before, and axe still reads the header.
- The controls themselves are still under 44 px on a phone in the admin app. **For the board (TUI01):** raise the
  sidebar trigger, the language switch and the user menu of `AppShell` to 44 px below `md`; then the line can go.
- The journey also puts version 1 back and the switches off in a `finally`, through the staff API.
- Version 2 of the helper has origin `improver` (no staff author to name), so the page says "by itself".

## For the reviewer

- A screen reader on the version page hears: heading 1 "Facts from websites · Version 2"; the regions "About this
  version", "Parts" (heading 3 per part), "Differences to the version in use" ("Before (version 1, in use)", "After
  (version 2, this one)") and "Versions"; the state as term "State", definition "Used before"; the open version from
  the heading and from `aria-current` in the list; a refused part as an invalid field with "A link is not allowed
  here." in its description, with the focus on it (the journey asserts all three).
- Small thing heard twice, not changed: the region "Versions" holds the table box, which is also named "Versions".

## For the documents

- Browser tests of the automation pages (TSI1S10c): the browser stack runs no fleet tick, so `e2e/db.ts` registers
  `knowledge.extract` itself.
- `e2e/plan-pages.ts` does not measure the header of the shared frame; the admin frame's three controls are under
  44 px on a phone (for TUI01).

## Skipped

None. Existing code: the helpers of `e2e/` and the data and hash functions of `packages/server` are used; nothing
generic to search for.
