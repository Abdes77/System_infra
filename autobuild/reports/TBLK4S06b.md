STATUS: DONE

`apps/client/test/pages.test.ts` goes over every file of `apps/client/src/pages/` and finds no fault today (the list of pages is empty). The rules are in `apps/client/test/fixtures/pages/faults.ts`; a made-up file beside it shows each fault. `apps/client/src/pages/ids.json` is new: `[]`.

## Done when

1. **Passes over the shipped files, and each fault fails with its sentence:** `pnpm test apps/client/test/pages.test.ts`: `Test Files 1 passed (1)`, `Tests 24 passed (24)`. The case "the pages that ship with the app > have no fault" reads the real folder, index.ts, ids.json, the catalog, the standard blocks and the catalogue. The other cases change one thing of `made_up.json` and expect the sentence, most of them as the only fault. Every sentence is also held to the shape "file, at place: what is wrong; what to do."
2. **A list of main with one more id:** case "with a list of ids of main that holds one more than this tree: the test names it" reads it through `mainVersionOf` from `fixtures/pages/with_main/main/...`. **Main cannot be read:** case "where main cannot be read: says so and passes": no fault, one note `... was not compared with main: <why>.`
3. **Gate's commands:** `pnpm test apps/client tools/test`: `Test Files 167 passed (167)`, `Tests 5232 passed (5232)`; `pnpm test apps/workspace`: 3 files, 28 passed; `bash autobuild/steps/tblk4.sh static`: `typecheck, lint and check: green`.

What a new page needs (S09, TBLK7 to TBLK12): its `<name>.json`, its texts in en.json, its line in index.ts, and its name and the ids of its pages and blocks in ids.json. No change of the test.

Rule 14: nothing searched, the rules are platform-specific. Reused: `parseConfigDoc`, the runtime's `pagesOf` (last, so nothing passes that the app cannot open), the standard block registry, `catalogue.json`, `mainVersionOf`.
NOT FROM BLOCKS: none

Deviations:
- **ids.json holds names too**, not only ids, because names are permanent as well. Every listed name must keep its file.
- **A page id cannot be exchanged:** the list alone does not show it, so main's version of each page file is read too, and every page and drawer id of it must still be there. A block may leave a page (its id stays in the list). A block id exchanged for a new one is therefore not found.
- **More is refused than the brief lists**, each because it would silently do nothing or needs one tenant: `openPage` (S06: it leads to "Page not found"), `createRecord`, `updateRecord`, `runWorkflow`, a setting the block's schema drops, an event, child or slot the block does not have, a variable the page does not declare, `{{…}}` in a text.
- **Views and operations:** no standard block names one yet. The test looks for `source.view`, `source.save`, `add.from.view`, any `operation`, and `check` and `totals` of `lines` (design 4.8), and proves it with made-up blocks. A later block that names one under another member needs that member added here.
- **A module given by a variable** (`{ "var": "page.module" }`) cannot be checked, nor can its keys.

Nothing was found wrong in packages/runtime.

Skipped: none.
