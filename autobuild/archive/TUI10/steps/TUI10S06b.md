# TUI10S06b · A page left empty goes, and so does a way to a page the person does not get

Depends on: TUI10S06a, TUI10S07. Requirements: QU10.2 of `autobuild/SPEC.md`.

## Gate note

`pnpm verify` takes longer than the gate's 1,000 s here, so the gate runs `node autobuild/steps/tui10-checks.mjs verified TUI10S06b`, the report's lines, and the step's tests with typecheck, lint and check beside them (`autobuild/COORDINATION.md` section 7).
Work in this order: the step's tests, `node autobuild/steps/tui10-checks.mjs beside <its paths>`, the other checks under "Done when", the report, and last one full verify (`pg_ctlcluster 16 main start` first): `node autobuild/steps/tui10-checks.mjs start TUI10S06b verify`, then `node autobuild/steps/tui10-checks.mjs wait TUI10S06b verify` until it prints the exit code. Put `Verify: exit 0 in <n> s` into the report. The log counts only for the code it ran on; after a green verify on an unchanged tree you run nothing again.
Red: repair the cause and start again. When every red file is untouched by this step and green alone (`pnpm test <file>`), write each with its error under `Finding:` and run the same verify in parts, `node autobuild/steps/tui10-checks.mjs start TUI10S06b parts` (typecheck, lint, check, then the tests in thirds, one after the other; all must exit 0; line `Verify: exit 0 in <n> s (parts)`). Three runs at most, then `STATUS: BLOCKED`.
**Reviewer:** changed nothing outside `autobuild/` and `docs/`: no verify, the builder's log holds. Changed code: one run with the kind `review-verify` (or `review-parts` by the same rule) and its `Verify:` line in `TUI10S06b.review.md`.
A full verify, a browser run, a seed and a KPI run each run alone: they share the database, the ports and the time limits. No limit is raised for a loaded machine.

## Outcome

A page of which hidden fields or block roles left nothing to see is not in the person's configuration: no page, no menu entry, no home page. A button to a page the person does not get is not there either, and no other block's action names such a page. Members and portal alike. By design part 19, 2.31 ("a page or navigation item left empty; a button … the member lacks is not shown") and configuration.md 5.7 (an item to a page that is not left is dropped).

## Read

- autobuild/SPEC.md: "Requirements" (QU10.2), "Rules for every step"; docs/design/part-19.md 2.31
- docs/contracts/configuration.md 5.4, 5.6, 5.7, 5.9, 5.13, 8.3; docs/HOWTO.md "How to change a frozen contract"
- packages/config/src/resolve.ts: `trimBlocks`, `pagesFor`, `resolve`, `pagesAsStored`; setting-ties.ts (the pattern: data beside it, own members only)
- packages/config/test/resolve-setting-ties.test.ts (`inputOf`, `forClerk`, `pageGone`), resolve-roles.test.ts; packages/blocks/test/setting-ties.test.ts; packages/blocks/src/standard.ts

## Owns

- packages/config/src/page-rest.ts (new); packages/config/src/resolve.ts (`trimBlocks`, `pagesFor`, `resolve`, their comments)
- docs/contracts/configuration.md 5.6 and 5.9 (the sentences of point 5), packages/config/test/contract/resolve-cases.json (cases added), tools/contract-frozen.json by `pnpm contract:record`, two `- CONTRACT` lines in docs/DECISIONS.md
- packages/config/test/resolve-emptied-pages.test.ts, packages/blocks/test/page-rest.test.ts (new); cases added to resolve-preview.test.ts, portal-resolve.test.ts, part-ts10a-pages.test.ts, config-resolved-pages.test.ts, packages/server/test/print/legal-entity.test.ts

## Do not change

What the step's `protect` list holds. Above all: every existing case of resolve-cases.json, the golden file, the blocks and the runtime (TUI10S06c), the navigation's look (TUI01), setting-ties.ts and solo-settings.ts.

## Interfaces

1. **page-rest.ts**, data and one pure function; no block type is named in resolve.ts:
   - `LAYOUT_BLOCKS`: `tabs` always; `text` only when its setting `text` holds no word in any language (there is no stack block: a `text` is the root of a page of several blocks). A `text` with words is content and keeps its page. A type that is not in the table (`stack`, `container`, any unknown one) is content: the browser draws a placeholder for it.
   - `ONE_WAY_BLOCKS`: `button` with its event `click`: a block that is nothing but the way its event leads.
   - `closePages(pages: readonly { page: ResolvedPage; lost: boolean }[]): ResolvedPage[]`. `lost`: `trimBlocks` left out at least one node of the page.
2. **The two rules**, repeated until nothing changes, because each feeds the other:
   - (a) an `openPage`, `openDrawer` or `openModal` in a node's `on` whose `pageId` names no page that is left goes; an `on` so emptied goes; a one-way block that so loses its event goes with what is under it, and its page has `lost` a node. A button stored without an action stays.
   - (b) a page that has `lost` a node and keeps only layout goes, as if its root were removed. A page stored empty, with nothing lost, stays for everyone.
   Pages that go by 5.4 (feature), 5.6 (roles) or 5.9 count as not left. Two pages that only lead to each other both stay. A worklist over an index from page id to the actions that name it, no recursion, linear in the nodes; the result does not depend on the order of the pages.
3. **Place:** in `resolve`, after `pagesFor`, before `homePageId` and `resolveNavigation`. So members, portal, `resolvePreview` ("View as" shows what the role gets) and the loader's cache have it by one call. `closePages` copies what it changes: the trimmed nodes share parts with the loaded documents. A page nothing is taken from is the same object as today.
4. **`pagesAsStored` is not closed:** it gives the pages before `closePages`. Mind its short cut `hiddenFields.ids.size === 0 ? resolvedPages`: it must take the pages before the closing. Print and e-mail templates have a root that is no layout and never go by (b). A report page left empty is `NOT_FOUND` for the export, by the code there is.
5. **The contract.** 5.6, at its end: "Last, when §5.9 has cleaned the pages: an action `openPage`, `openDrawer` or `openModal` whose `pageId` names no page that is left is removed from the `on` of its node, an `on` emptied so with it, and a node of type `button` that loses its `click` so is removed with everything under it; a page that lost a node by this section or by §5.9 and keeps no node but layout (type `tabs`, or type `text` whose `text` holds no word) is dropped as if its root were removed. Both are repeated until nothing changes. A page, a list or an action stored empty stays." 5.9: "nothing else inside it is filtered or changed" gains "but for the actions of §5.6". Each record line names its file, clause, reason and `autobuild/reports/TUI10S06b.review.md`.
- **resolve-cases.json**, added: a page of a blank `text` whose only list is of another role, with its item and home page; a button and a list row to a page of another role; a chain (page A holds only a button to page B, B is emptied, both go). No expected value of an existing case changes.
- Checked by reading on 24 December 2026: no golden result and no role of templates/crm changes, and no hash of access-rules.test.ts. A difference there means the rule is too wide.

## Done when

- `node autobuild/steps/tui10-checks.mjs beside packages/config/test packages/blocks/test/page-rest.test.ts packages/blocks/test/setting-ties.test.ts packages/permissions/test/matrix/part-ts10a-pages.test.ts packages/server/test/isolation/config-resolved-pages.test.ts packages/server/test/permissions packages/server/test/print/legal-entity.test.ts packages/runtime/test/device` exits 0, with the cases named here
- (b): root blank `text`, root `tabs`; lost by a role, by a hidden field, by (a); nested layout; stored empty; words in the root, in one language only; blanks only; one visible block beside emptied tabs (all stays as today); an unknown type; the home page of a second held role; a menu group left without a child
- (a): each of the three actions; a button, `rowClick`, `create`, `cardClick`, `edit`, `open`, `saved`; the target gone by feature, role, hidden field, (b); a button with `setVariable`, `createRecord`, `runWorkflow`; an unbound one; a button as root; one in a slot; a chain of three; two pages that lead to each other; a page that leads to itself
- portal: a button to a page of members only; preview: "View as" and a page only the draft has; `pagesAsStored` with and without a hidden field holds the button and the emptied page; no argument is changed; the order of the objects changes nothing (fast-check)
- `packages/blocks/test/page-rest.test.ts`: every registered block that takes children or slots is decided as layout or content (`figure`: content), every one with events as one-way or not, so a new block makes the test red until someone decides; `LAYOUT_BLOCKS.text` fits the schema of `text`
- through the API (`config.resolved`) and in the matrix (its number in the head): id, key, title and menu label of a page that went, and the label of a button to it, are nowhere in the member's answer; the admin's is as stored
- `pnpm kpi:k2 --gate` and `node tools/checks/frozen.mjs` exit 0
- the report says under `Seen:` what changes for each role of templates/crm and in the golden file (expected: nothing), and under `Hand over:` for S06c which events now arrive unbound
- **For the reviewer:** the diff, `resolve.ts` from `trimBlocks` to `pagesAsStored`, page-rest.ts, the contract's sentences against the code. Plant, one at a time, and see a test go red: a `text` with words as layout; a page stored empty dropped; `lost` not set for a role; only one round; `openModal` forgotten; an unbound button removed; navigation or home page worked out before the closing; `pagesAsStored` closed; the portal left out. Name `docs/contracts/configuration.md` and `packages/config/test/contract/resolve-cases.json` by their full paths (`frozen.mjs --reviewed` looks for them), and `Reviewed on: <model> at <effort>`
- last: the full verify of the gate note, its `Verify:` line in the report

## Out of scope

- how a list, board, calendar or detail view looks without its action (S06c); an emptied tab beside a visible one; a page whose blocks are only hidden by `visibleWhen` or by a block's own feature

## Rules that hold in every step

Git only to read; never `autobuild/ab.mjs`, `playwright install` or another agent. No limit raised, no test skipped, retried or loosened; no `autobuild/UI_DEFERRED.md` row. Look for existing code first (`autobuild/RULES.md` 14, 15). Data only through the hooks of `@erp/blocks`; no right worked out on the screen; what a person may not see is not named, not counted, not hinted at; an error's text comes from the catalog by its code, never from the server's message.
Texts in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; `start/end`; colours from tokens; controls 36 px, on the phone 44 px; sizes from the SPEC's table "Sizes, read from the mock-ups"; `import()` for heavy parts. fast-check 5: every `fc.assert` is awaited or returned. A procedure proven missing or wrong and not named here: write the proof in the report under `Defect:`, do not build around it.
Report `autobuild/reports/TUI10S06b.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each entry `Finding:`, `Defect:`, `Seen:`, `Shell:`, `Deviation:` on one line of its own, so that later steps can grep it. Every default you take: one line `- TUI10S06b: ...` in `docs/DECISIONS.md` under "Final build, track TUI10" (make the heading at the end if it is missing; the file is 3 MB, find it with `grep -n`). Stop every server you started.
