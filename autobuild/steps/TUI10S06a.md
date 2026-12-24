# TUI10S06a · A calendar, list, detail or form that lost its whole list to hidden fields goes

Depends on: TUI10S03. Requirements: QU10.2 of `autobuild/SPEC.md`. Asked for by TUI09 (board order 306).

## Gate note

`pnpm verify` takes longer than the gate's 1,000 s here, so the gate runs `node autobuild/steps/tui10-checks.mjs verified TUI10S06a`, the report's lines, and the step's tests with typecheck, lint and check beside them (`autobuild/COORDINATION.md` section 7).
Work in this order: the step's tests, `node autobuild/steps/tui10-checks.mjs beside <its paths>`, the other checks under "Done when", the report, and last one full verify (`pg_ctlcluster 16 main start` first): `node autobuild/steps/tui10-checks.mjs start TUI10S06a verify`, then `node autobuild/steps/tui10-checks.mjs wait TUI10S06a verify` until it prints the exit code. Put `Verify: exit 0 in <n> s` into the report. The log counts only for the code it ran on; after a green verify on an unchanged tree you run nothing again.
Red: repair the cause and start again. When every red file is untouched by this step and green alone (`pnpm test <file>`), write each with its error under `Finding:` and run the same verify in parts, `node autobuild/steps/tui10-checks.mjs start TUI10S06a parts` (typecheck, lint, check, then the tests in thirds, one after the other; all must exit 0; line `Verify: exit 0 in <n> s (parts)`). Three runs at most, then `STATUS: BLOCKED`.
**Reviewer:** changed nothing outside `autobuild/` and `docs/`: no verify, the builder's log holds. Changed code: one run with the kind `review-verify` (or `review-parts` by the same rule) and its `Verify:` line in `TUI10S06a.review.md`.
A full verify, a browser run, a seed and a KPI run each run alone: they share the database, the ports and the time limits. No limit is raised for a loaded machine.

## Outcome

A person who may see none of the fields a calendar, a list, a detail view or a form is made of does not get the block, instead of an error box that says its settings could not be upgraded. When the block is the page's root, the page, its menu entry and its place as home page go too. Whoever may see one of the fields gets the block with that field, and the admin gets it as stored. The cause is repaired in the configuration, in the place TUI10S03 made; no second mechanism.

## Read

- autobuild/SPEC.md: "Requirements" (QU10.2), "Rules for every step", "Defects" DU10.6 and DU10.10
- docs/contracts/configuration.md 5.9; docs/HOWTO.md "How to change a frozen contract"
- packages/config/src/setting-ties.ts, solo-settings.ts; packages/config/src/resolve.ts from `prune` to `trimBlocks`; autobuild/reports/TUI10S03.review.md, its three `Seen:` lines
- packages/config/test/resolve-setting-ties.test.ts (`inputOf`, `forClerk`, `gives`, `pageGone`); packages/print/test/setting-ties.test.ts; packages/blocks/test/hidden-settings.test.ts
- packages/blocks/src/blocks/{calendar,list,detail,form}/settings.ts; packages/print/src/blocks/settings/{common,field,fields}.ts

## Owns

- packages/config/src/setting-ties.ts, packages/config/src/resolve.ts (points 2 and 3 below; its comments)
- docs/contracts/configuration.md 5.9 (the second exception only), tools/contract-frozen.json by `pnpm contract:record`, the `- CONTRACT` line in docs/DECISIONS.md
- packages/blocks/test/setting-ties.test.ts (new); packages/config/test/resolve-setting-ties.test.ts, packages/print/test/setting-ties.test.ts, packages/permissions/test/matrix/part-ts10a-pages.test.ts, packages/server/test/isolation/config-resolved-pages.test.ts, packages/config/test/resolve-preview.test.ts (cases added; the expectations named under "Tests that change")

## Do not change

What the step's `protect` list holds. Above all: the frozen contract tests, `docs/contracts` but for 5.9, `tools/checks`, existing browser specs, the blocks themselves (their look and code; `form` and `detail` are TUI09's), the shell, the navigation and the tokens (TUI01).

## Interfaces

1. **Four rows**, nothing tied: `calendar`: `sources`; `list`: `columns`; `detail`: `sections`; `form`: `sections`. All four are required with `min(1)`. Tried on a copy of the code on 24 December 2026: the rows alone give what order 306 asks; `withoutTied` needs no change for them.
   - **Nested lists** (`sections` holding `fields`): `prune` takes a hidden field out of `fields`; a `fields` that so becomes empty stands in an array, so it takes its section, title included, and never leaves an empty section. `withoutTied` asks each section alone: only when every section went does the block go. A section whose title is or holds a formula over a hidden field goes with its visible fields, by the general rule. `columns` of a list go one by one; its `sort` and a form's `defaults` lose their entries and stay as `[]`, which their schemas take. A source of a calendar goes with its start, end or filter; title and colour go alone (`solo-settings.ts`, applied first).
   - A list stored empty stays as stored, also a section stored with `fields: []` beside one that went: a builder's own mistake keeps its box, for everyone.
   - No other standard block has such a list: `board.cardFieldIds` is optional, the tabs name no field.
2. **A tied setting of the wrong shape** (hand-over note 3): a string where the row expects an object, `sort: "pay_sum"` or an element `"pay_sum / heads"` of `calculated`, is read as the value the object would hold and goes with the key it names. Any other shape stays.
3. **A path is one part** (hand-over note 4): `via` of `print.fields` (in each element of `fields`) and of `print.field` is a path. When one of its steps is hidden, the element goes, for `print.field` the node. Today the path is cut and then leads to another field, or, emptied, to the printed record itself. Data beside `setting-ties.ts` or in it, per type and member as in `solo-settings.ts`, never a list of names in resolve.ts; packages/print/test/setting-ties.test.ts proves it against the schemas, and that no other print or report setting holds such a path.
4. **The contract, 5.9, second exception:** its list of needed lists gains `calendar`: `sources`, `list`: `columns`, `detail` and `form`: `sections`, so that "these four with nothing tied" becomes eight; one sentence each for points 2 and 3. Nothing else in 5.9 moves. The record line names clause and reason and `autobuild/reports/TUI10S06a.review.md`, as TUI10S03 did.
5. `pagesAsStored`, print templates and strict mode go on as before. A page that names nothing hidden resolves to exactly the object it does today; no hash of packages/config/test/access-rules.test.ts changes.
- **Tests that change**, because they pin the broken block: resolve-preview.test.ts "name no field of a type the published policy closes" and config-resolved-pages.test.ts (the companies list of `limitedRoot`, the list on the draft's new type in the admin's own preview) expect a list with `columns: []`: now the node is not there. packages/print/test/setting-ties.test.ts looks every type up among the print blocks: it keeps the whole table in "are the decided ones", proves the types it knows, and says that the rest is exactly the four. Each such change stands in the report with its reason. Any other red test, above all one under `test/contract`: read why; the code is wrong until proven otherwise.

## Done when

- `node autobuild/steps/tui10-checks.mjs beside packages/config/test packages/print/test/setting-ties.test.ts packages/blocks/test/setting-ties.test.ts packages/blocks/test/hidden-settings.test.ts packages/permissions/test/matrix/part-ts10a-pages.test.ts packages/server/test/isolation/config-resolved-pages.test.ts packages/server/test/permissions packages/runtime/test/device` exits 0, with the cases named here (before it the four files without a database alone, they take seconds and are a check of their own in the gate: both `resolve-setting-ties` and `setting-ties` files and part-ts10a-pages.test.ts)
- cases per block: one of two hidden, all hidden, the root (page, menu entry and home page go; with a second role the home page is that role's), under a stack and in a slot of tabs (only the block goes), stored empty, an admin; for the sections: two sections with one emptied, both emptied, one stored empty beside one emptied, a title with a formula over a hidden field; for the calendar: a hidden start, end, filter, a type the person may not read; points 2 and 3 with one hidden step of two, the only step, none
- `packages/blocks/test/setting-ties.test.ts`: every row of a standard block against its schema as packages/print/test does it, and that the rows are exactly the registered blocks whose needed list can lose its last field (rows of blocks not registered yet, as `report.table`, are passed over, so a later step needs no change here). And the proof that there is no error box: for each of the four, every subset of three fields hidden, `resolveConfig` gives no block or one whose settings its schema parses
- through the API (`config.resolved`) and in the matrix of part-ts10a-pages.test.ts (new places; its number in the head): the member's answer holds neither the ids and keys nor the section titles, sources and headings of a block that went; the admin's page is as stored
- `pnpm kpi:k2 --gate` and `node tools/checks/frozen.mjs` exit 0
- the report says under `Seen:` which pages and menu entries of the roles of templates/crm go now (compare `resolveConfig` for each role before and after), and under `Hand over:` in one line what TUI09 (chain D, order 306) can test: the calendar case, and on which branch it stands
- **For the reviewer:** the diff, `resolve.ts` from `prune` to `trimBlocks`, `setting-ties.ts`, the four settings schemas, the new tests; break the rule and see the tests go red. Name `docs/contracts/configuration.md` by its full path in the report (`frozen.mjs --reviewed` looks for it), and `Reviewed on: <model> at <effort>`
- last: the full verify of the gate note, its `Verify:` line in the report

## Out of scope

- a container (a stack, the tabs) that is empty because all its blocks went: it stays, as after TUI10S03; a button to a page that went shows "not found", as today
- the look and the code of the four blocks; the calendar's own test (TUI09)

## Rules that hold in every step

Git only to read; never `autobuild/ab.mjs`, `playwright install` or another agent. No limit raised, no test skipped, retried or loosened; no `autobuild/UI_DEFERRED.md` row. Look for existing code first (`autobuild/RULES.md` 14, 15). Data only through the hooks of `@erp/blocks`; no right worked out on the screen; what a person may not see is not named, not counted, not hinted at; an error's text comes from the catalog by its code, never from the server's message.
Texts in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; `start/end`; colours from tokens; controls 36 px, on the phone 44 px; sizes from the SPEC's table "Sizes, read from the mock-ups"; `import()` for heavy parts. fast-check 5: every `fc.assert` is awaited or returned. A procedure proven missing or wrong and not named here: write the proof in the report under `Defect:`, do not build around it.
Report `autobuild/reports/TUI10S06a.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each entry `Finding:`, `Defect:`, `Seen:`, `Shell:`, `Deviation:` on one line of its own, so that later steps can grep it. Every default you take: one line `- TUI10S06a: ...` in `docs/DECISIONS.md` under "Final build, track TUI10" (make the heading at the end if it is missing; the file is 3 MB, find it with `grep -n`). Stop every server you started.
