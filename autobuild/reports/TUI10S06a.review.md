Reviewed on: claude-fable-5-2 at high (the effort the plan sets for this review; the session does not show its own effort)

# TUI10S06a review: a calendar, list, detail view or form that lost its whole list to hidden fields goes

Result: the step's code is right and was not changed. Three plants stayed green, so three tests were missing; they are written, and one assertion was added to a fourth test. No fault in `packages/config/src`.

Verify: exit 0 in 2682 s

(`.tmp/TUI10S06a-review-verify.log`, kind `review-verify`, tree `843f1787d3e8c3e1` at its first and last line: 2,249 test files and 90,864 tests passed, 63 skipped, none by this step or this review. One run.)

Frozen contract files changed by the step, each with its `- CONTRACT 2026-12-24` line in `docs/DECISIONS.md` and its hash in `tools/contract-frozen.json` (`node tools/checks/frozen.mjs`: "53 frozen files match the manifest"):
- `docs/contracts/configuration.md` (clause 5.9, the second exception: four more needed lists, a tied setting stored as a string, a path is one part; then the merge line of main's portal words).
- `packages/config/test/contract/resolve-cases.json` (the expected values of four cases, two cases and the document `homereaders` added, one sentence in `about`; no input of an older case, no layer and no older document changed, checked member by member against `6efd06208^`).

A path the step may not change, changed by this review: `packages/runtime/test/render/answer-screen.test.tsx`. Reason: the brief asks the reviewer to plant `outputs`, `emails` and `print` into a screen of the assistant and to write the test a green plant shows missing; that file is the test of that wall. Two probes and their control were added, the stand-in gained the feature `print.emails` and `print.emailPreview`; nothing it expected before changed (35 of 35 pass). Recorded in `docs/DECISIONS.md` (`TUI10S06a (review)`).

## Problems found

1. Medium (a missing test of an audience boundary), `pagesAsStored` for the portal. With `pagesFor(objects, features, held, 'members', NONE)` in `pagesStored` of `packages/config/src/resolve.ts`, a person of the portal gets the members' pages without `roles` as print templates; 2,041 of 2,041 tests of `packages/config/test` and the step's other fast files stayed green. The code is right; nothing pinned it.
   Test: `packages/config/test/resolve-setting-ties.test.ts`, the portal case of each of the four blocks: a page of the members stands in the stack; the portal's stored pages are exactly its two pages, the members' page id is nowhere in its answer, and a member gets that page in the answer and as stored (control). The plant now turns 4 tests red.
2. Medium (a missing test of a wall), `packages/runtime/src/render/AnswerScreen.tsx`. `outputs: rt.outputs` or `emails: rt.emails` added to `readingRuntime` stayed green (35 of 35): the test probed `print`, `reports` and `ask` only.
   Test: the probe of "refuses the calls of a block that asks for no right first" also asks `useOutputs()` and `useEmailTemplates()`: absent in a screen, there on a page (control). Each plant now turns that test red.
3. Low (a test that passed by coincidence), `packages/server/src/print/load.ts`, the part the merge joined by hand. Without the line that asks for the names of a list's system person fields (`createdBy`, `ownerId`), 210 of 210 tests of `packages/server/test/print` and `packages/server/test/reports` stayed green: in the one page that prints `createdBy` the creator is also the value of a custom person field, so the name came by that way.
   Test: `packages/server/test/reports/load.test.ts`, "loads the name and the label for the system fields a list prints, and none without them": a deal made by a member whom no value names; the list with `createdBy` and `id` asks `listPeople` for exactly that member and the person's store for the label of the row's id; the list without them asks neither. Plant red: 1 test (the name), 2 tests (the label of `id`).
4. Added, no fault: `packages/server/test/print/legal-entity.test.ts`, last case, now also says what the person is given in place of the report page (below).

## The reviewer's own proof of the three files of expectations

A script of my own (not kept, not the builder's): `packages/config/src` copied, `resolve.ts` and `setting-ties.ts` put back to the state without the step (the functions from `GONE` to `pageHead` are byte for byte those of `6efd06208^`, the rest is main's merge). For every case the old result is turned into the expected one by the rule alone (a node of type calendar, list, detail or form whose needed list is empty in the old result and was not empty as stored goes; a page whose root is such a node goes; its menu entries go, and groups left without a child; a home page that named such a page passes to the next held role by order, key, id) and compared as a whole with the result now. `pagesAsStored` is equal on both sides in every case.

Finding: `packages/config/test/contract/resolve-cases.json`: 40 results (38 before the two added), 8 differ, by 8 lists at the root, 8 pages, 8 menu entries, 8 emptied groups, 1 home page; no difference the rule does not explain. Expected values changed in exactly four cases, the four the brief names.
Finding: `packages/config/test/access-rules.test.ts`: 151 results, 81 differ, by 82 lists inside a page, no page, menu entry or home page. 21 of 23 hashes changed; the old code gives every old hash, the code now every new one.
Finding: `packages/config/test/golden/resolve-before-audience.json`: 507 results, 300 differ, by 306 lists inside a page; between the old and the new file only the member `pages` differs, the cases are the same 507; the old code gives the old file, the code now the new one, and the new file is what my rule makes of the old one.
Finding: the two added contract cases are needed: with the order of roles turned, with key before order, or with id in place of key, only they go red (1 test each); "a home page that is not kept counts" turns 3 older cases red.

## Plants (each alone, then put back; red tests of `packages/config/test` with the step's fast files, 2,041 tests)

- a block removed although one element is left: 93 red. No row for calendar 20, list 64, detail 17, form 22 (a block that stays with an empty list).
- a hidden source still drawn: its end goes alone 9, its start goes alone 16, its filter is cut out 4.
- something hidden in the settings sent: an emptied section stays with its title 43; the settings of a form sent as stored 28; a formula in a text not read 21; the key of a hidden field in a calculated column stored as a string 4.
- a section that goes although a visible field is left: 10. A path cut as before: 8. A list stored empty takes the block: 6.
- the merged `resolve.ts`: the portal's pages not trimmed 7; the member's policy not applied 5; `pagesAsStored` gives the trimmed pages 81; the portal policy's hidden fields not hidden in pages 6; the portal's stored pages as for members 0, then 4 (problem 1).
- `print/load.ts`: no names for a list's system fields 0, then 1 (problem 3); no label for a row's `id` 1, then 2; company names asked for an id no value gave 1 (`askedIds()` of `legal-entity.test.ts`).
- `legal-entity.test.ts`, last case: `reportPageOf` gives a page without a report block the person sees: 1 red.
- `AnswerScreen.tsx`: `print` 1, `reports` 1, the whole runtime 1, `outputs` 0 then 1, `emails` 0 then 1 (problem 2).

## The three places of the merge

- Paragraph 5.9 of `docs/contracts/configuration.md`, compared word by word with both sides: it is the track's text (TUI10S03 and this step) with main's portal words in the sentence on `roles`, nothing lost or doubled. `resolve.ts`: only the imports were a conflict; `pagesFor` takes the audience and the hidden fields together, the stored pages use the same audience, and the hidden fields of the portal policy and of the member's own policy reach `trimBlocks` (plants above).
- `packages/server/src/print/load.ts`: ids for labels, people and companies come only from rows, totals and formula values the person's store returned; the system fields of a list are read from the row beside them.
- `packages/server/test/print/legal-entity.test.ts`: no page is right because the file is the page the person sees (TUI10S04), and a page with a message in its place would tell them that the report holds something hidden from them; a page that never held a report answers the same code. What they are given instead, now asserted there: the page in `config.resolved` with an empty stack, so no report block and no export button on it, and no id of the hidden field; the stored page of the print path still holds the table.

Seen: out of scope by the brief, with its place: the emptied page and its menu entry stay (`trimBlocks` of `packages/config/src/resolve.ts` keeps a container without children); a button to a page that went shows "not found" (`packages/runtime/src/render/PageView.tsx`).
Seen: a report page on which only `report.export` or `report.params` is left still counts as a report page (`hasReportBlocks` of `packages/server/src/print/template.ts`): its button gives a file with the title alone, TUI10S04's rule, tested in `packages/server/test/reports/page-and-file.test.ts` ("nothing left to show"). No button leads to a file that is not there.
Seen: templates/crm resolves equal before and after for no role, admin, sales, viewer and all roles, with all features and with none, as a member and as the portal (my own run): no page and no menu entry goes.

## Callers followed

`prune`, `pathsIn`, `withoutTied` and `trimBlocks` are reached only through `pagesFor`, from `resolve`: `resolveConfig` (apps/admin's two sources with every role of the draft; `emptyAccess` and the staff context with an empty stack, so no page), `resolveWithin` (`resolvedFor` of the loader, members and portal, kept with `copyStoredPages`), `resolvePreview` (two calls of the loader), and `pagesStored` with no hidden field for `pagesAsStored` (`findTemplate` and the template list of `packages/server/src/print/template.ts`; `reportPageOf` and `titleOfPage` read the trimmed pages). The device copy stores the server's answer and resolves nothing itself. No other mechanism was added.

## Checked and found right

- `setting-ties.ts`: four rows with nothing tied, `PATH_SETTINGS` as data per type and member; no list of names in `resolve.ts`. The four schemas need the list with `min(1)`; `fields` of a section is the only nested one and takes its section.
- Tests assert what they say: the clerk's answer is compared with `toStrictEqual`, the admin and `pagesAsStored` get the page as stored in every case, the block test parses what is given with the block's own schema for every subset of three hidden fields.
- The builder's figures match mine (8, 81 and 82, 300; 20, 17 and 22 red without a row).
- Nothing copied from elsewhere; no new dependency; `THIRD_PARTY.md` needs no row.

## Ran

- the four fast files: 355 passed; after the review `packages/config/test` with them: 2,041 passed.
- `node autobuild/steps/tui10-checks.mjs beside` with the brief's paths and the three test files changed here: exit 0, 93 files, 2,425 tests, "typecheck, lint, check and the tests passed".
- `pnpm kpi:k2 --gate`: exit 0, "100% (22647 of 22647 matrix cases pass, 0 fail".
- `node tools/checks/frozen.mjs`: exit 0.
- 33 plants, each with its tests; the full verify above, last, on the unchanged tree.

Read: the brief; `git show 6efd06208 -- packages docs tools`, `git show e1661b0b2`, `git show 2aab6dc90`, `git show --cc 140dbc181 -- packages` and both sides of `resolve.ts`; `resolve.ts` whole; `setting-ties.ts`, `solo-settings.ts`; the four settings schemas; the six test files of the step; `print/load.ts`, `print/template.ts`, `print/build.ts`; `AnswerScreen.tsx` and its test; the loader's callers; the builder's report.

Changed by the review: `packages/config/test/resolve-setting-ties.test.ts`, `packages/runtime/test/render/answer-screen.test.tsx`, `packages/server/test/reports/load.test.ts`, `packages/server/test/print/legal-entity.test.ts`, one line at the end of `docs/DECISIONS.md`. No source file.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/steps/TUI10S06a.md`
- `packages/runtime/test/render/answer-screen.test.tsx`
