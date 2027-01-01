Verdict: the merge is right after four repairs (one in product code). No text, registration or test of either side is lost.

Independent reading of the merges 5a3b7c5716, a2542cf40e, 85b17788fa and b3e58bd86e (main 20ffb91152 and 07ecfa14fa into TUI09, base 2efc83bb8f).

## What was read

- The 35 files both sides changed (the second merge adds none to that list). Each was compared by machine: for every line, the count after the merge against base plus the changes of both sides; every difference was then looked at. Besides the documents and readings, differences stand only where both sides had added the same lines (the print button, its tests, its texts, its registration) or where the conflict was joined by hand, and those are right.
- `en.json` and `ar-XB.json`, compared by key on three sides: 10,287 texts, each as its side has it; no doubled key. No tracked JSON file outside the archives has a doubled key in one object.
- `print.button`: the merged block is TUI09's, which is main's plus the wrapping of long text; its tests are the same on both sides.
- Both sides' meetings without a common file: `BlockProps.leads`, `page-rest.ts`, `offeredNodes` beside `throughNodes`, the lazily loaded writes of `data/timeline.ts`, the seed's features and names, the CRM pages, the documents.

## Found and changed

1. **MUST, repaired. The timeline did not know main's rule for a control whose event leads nowhere** (`BlockProps.leads`, TUI10S06c). `timeline` has the events `add` and `openRelated` since TUI09. Where the page they open is not the person's, main takes the action away, and the "Log ..." buttons and the button of a related record stayed and did nothing. Now there are no add buttons without `add`, and a related record is plain text without `openRelated` (`timeline/AddButtons.tsx`, `Component.tsx`, `Entry.tsx`). Test: `timeline/related.component.test.tsx`, "is plain text, and its page has no add button, where the events lead nowhere". The list, detail and calendar already ask; `list/CreateButton.tsx` and `detail/Actions.tsx` are drawn only after they did. Cancel of a form stays: it also empties the form.
2. **MUST, repaired. Main's table of events was red**: `packages/blocks/test/page-rest.test.ts`, "every block with events is decided". `timeline` is decided `null` (it shows its activity without a way).
3. **MUST, repaired. `packages/server/test/crm-pages.test.ts`, "without the keys" for admin, sales and viewer**, expected an action of `interaction_new` to the absent calendar page. `closePages` of main takes such an action out, so no such action is left. The expectation is now `[]` in both cases, and a new test (six cases) proves that the action is stored, that the calendar page is absent without `calendar.view`, that the action is gone from the resolved page then, that the form and its `saved` stay, and that with the key all is as stored.
4. **SHOULD, repaired. Documents**: `docs/BLOCKS.md` had the section "Print button" twice (each side's): one is left, with TUI09's sentence on long text and main's on the document's button. `leads` and the timeline's entries name the new rule. `docs/ARCHITECTURE.md` named a heading main had renamed and said `gallery` has no `print.templates`, which it has since TUI10. Two lines in `docs/DECISIONS.md`.

## For others

- **Known fault, not repaired here (the keeper of main has it): a report's spreadsheet export writes a sheet for a tab whose feature is off.** It was there before the merge. A repair was tried, passed its tests and was taken back on the coordinating session's word. It was: in `walkReport` (`packages/print/src/report/sheets.ts`) and in `leftOutNodes` (`packages/server/src/print/build.ts`), for a node without a definition, count it as left out when `throughNodes(node)` is empty and it is not the root, and visit `offeredNodes(node, walk.features)` in place of `throughNodes(node)`. The count must go on asking `throughNodes`, or a `tabs` block whose every tab is off would count as left out. Tests: a page with one open tab and one whose key is off, and a `tabs` block with only such a tab, in `packages/print/test/report/sheets.test.ts` and `packages/server/test/print/given-page.test.ts`. Then the sentences in `docs/BLOCKS.md` (tabs) and `docs/BUILD_REPORT.md` (table and known faults) go.
- **The floors.** Listed without a browser: `test:e2e` 297 tests, `test:a11y` 85. Without the track's own files main has 294 and 82; the track adds 3 tests, not 6 (`timeline.spec.ts` 1, `crm-depth.spec.ts` 2), and they count in both suites. So 296 and 80 can be met and nothing was lowered, but the sum "290 plus 6" is not the reason, and the floors leave 1 and 5 tests unnoticed. After a green run of both suites `node tools/accept/run.mjs --floor --raise` lifts them to 297 and 85. Not changed here: a floor is lifted to what passed.
- `docs/acceptance/suites.json` holds main's readings of the two suites (284 and 78 passed), under the floors. Both suites must run on this tree before `--floor` can pass.
- Time of `test:e2e`: main's last run took 2,240 s of 2,400 s for 284 tests; this tree has 297. Little room or none.

## Checks run

- After the last edit: `page-rest`, the timeline, `leads` and security tests of blocks, `crm-pages`, `sheets`, `given-page`, `timeline-block` of runtime: 493 passed in 18 files. `pnpm check`: exit 0. Typecheck of blocks, print and server: clean. Biome: no error.
- Before the edits of points 2 and 3: blocks, print, config, builder, runtime, `tools/ai`, `tools/seed`: 13,334 passed, 1 red (point 2). The CRM pages, reports, print and CRM upgrade tests of the server: 724 passed, 2 skipped, 3 red (point 3).

## Not checked

- No browser suite, KPI or `pnpm verify`, as ordered. That the browser journeys of both sides hold together on `acme` and `gallery` was judged from the seed and the specs only in part (features, names, tenants), not by a run.
- Files only main changed were not reviewed as such.
- `docs/acceptance/suites.json` was changed in the tree by another process; not touched here.
