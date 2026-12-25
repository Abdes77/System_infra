# TUI10S06d review: what is left of a hidden thing, and the merge of main (a349ef219)

One problem fixed, two missing tests added. The resolver, the contract and the refusal rule were right as built.

Reviewed on: opus at high (claude-opus-5-6; high is the effort the plan sets for this step, the session does not show its own effort)

Verify: exit 0 in 2575 s

First run of `review-verify`, on the merged code with the changes below: `Test Files 2508 passed | 34 skipped`, `Tests 111334 passed | 63 skipped`. Nothing under `PRODUCT` was changed after it.

## Problems found

1. **Medium, repaired. A made file of one user could be downloaded for the next user on the same browser.** `download` in `packages/runtime/src/data/print.ts` asks for a link and then opens it. When somebody else signed in while the link was on its way, the page still opened it, and the link opens the file for whoever holds it. It could also ask for the link in the second user's name. Main's side of the merge guards record writes against this (`OwnCache.mine`); this track's `outputs` did not use the guard. Now `download` ends with `UNAUTHENTICATED` in both cases. Shown red first (2 failed), green after.
2. **Low, test added. Nothing proved that print answers do not pass from one user to the next.** The cache keys of `print.*` name the tenant only. `packages/runtime/test/data/owner-print.test.tsx` (new, 5 tests) covers the document, the e-mail, the template titles and the made file: nothing of the first user is shown or held, late answers are dropped, the first user's refusal is not the second's. Reads were already right.
3. **Low, test added. Nothing but the browser suites proved that the gallery kept the features of both sides.** With `design.packs` taken out of `tools/seed/index.mjs`, all 391 tests of `tools/seed` stayed green. `tools/seed/gallery.test.ts` now names `calendar.view`, `settings.module` and `design.packs`; without `design.packs` it is red.

## Changed files

- `packages/runtime/src/data/print.ts`: the guard, passed in as the option `mine`.
- `packages/runtime/src/data/RuntimeDataProvider.tsx`: **a path the builder may not change.** One call and its dependency list, to hand `cache.mine` to `createOutputsRuntime`. Reason: the mistake of point 1 is in this joined file, and only the provider knows whose cache it is.
- `packages/runtime/test/data/owner-print.test.tsx` (new), `tools/seed/gallery.test.ts`.
- `docs/DECISIONS.md`: one line, `TUI10S06d (review)`. `autobuild/kpi.json`: written by the K2 run.

## Frozen contract files the step changed

- `docs/contracts/configuration.md` (5.6 at its end, 5.9 second exception)
- `packages/config/test/contract/resolve-cases.json` (five cases, the document `tabslots`, one sentence in `about`)

Both match the code and have their CONTRACT line. The review changed neither. `node tools/checks/frozen.mjs`: exit 0, `54 frozen files match the manifest`.

## Planted faults

One at a time, each put back (the diff had the same hash before and after the round). Failed tests in brackets.

- Tabs: slot kept (20), slot of a twin `id` taken (1), orphan slot taken (3), `lost` not set (3), tabs block kept with no tab (4), list stored empty dropped (8).
- Print button: compared with `pages` (10), with every page of the stack (16), without the setting taken (4), portal left out (1), preview left out (1), roles of the root not asked (6), `pagesAsStored` closed too (8).
- Refusal: forgotten at the next fault (22), every fault read as one (32).
- Joined code: print answers left in the cache for the next user (3), provider not drawn anew (3), `emails` not given (21), `outputs` only with `print.templates` (4), a gallery feature lost (0 before the new test, 1 with it).
- Joined code, `building` not given: 653 runtime tests stayed green. By reading, `packages/builder/test/preview/view-as.test.tsx` asserts it through the preview; I did not run that file with the fault in.
- The repair: link opened after the switch (1), link asked for after the switch (1).

Not planted: the slot rule left out for the portal or the preview alone. Both use the one path in `trimBlocks`, and the builder's report has those two.

## Read

- Callers: `closePages` and `pagesFor` are called only in `resolve`, for members, portal and preview. `reached` asks the same three questions as `pagesAsStored`. `readAfterRefusal` and `isRefusal` are used in `print.ts` only; main has no second copy.
- After a refusal the print dialog gets no file, so it shows its error text; a later success does not download the same file twice.
- `hidden-value.test.ts`: compares the clerk's output for two deals, checks that the admin's holds the values, and searches the written forms. It asserts what the report claims.
- Merge: `RuntimeDataProvider.tsx` is main's file plus this track's `building`, `outputs` and `emails`, with nothing of main's removed. `configuration.md` took exactly main's changed lines on top of ours, and its merge line holds the right hash. `tools/seed/index.mjs` and `e2e/README.md` name the features of both sides. `docs/DECISIONS.md` lost no line of ours; one line of an older track (K1, `feed.expire()`) stands with main's added note.
- No copied file, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm kpi:k2 --gate` on the merged code: exit 0, `K2: 100% (23988 of 23988 matrix cases pass, 0 fail`.
- The runtime's data and print tests after the repair: 23 files, 357 tests passed.
- Not run by me: `pnpm kpi:k1 --gate` (the brief gives its result on the merged code; my change came after it and touches the browser's data layer only), and the browser suites.

## Findings, not repaired

Finding: by reading, not run: the CSV export of a list (`exportCsv` in `RuntimeDataProvider.tsx`, `CsvTools.tsx`) and the PDF of an open page (`packages/runtime/src/print/printPage.ts`) have the gap of point 1 too: an answer that comes after another user signed in is still saved as a file. Both are main's code and outside this step.
Finding: the builder's three findings stand; the one about main's record hooks giving their last answer beside a refusal is worth a step of its own.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/steps/TUI10S06d.md`
- `e2e/README.md`
- `packages/runtime/src/data/RuntimeDataProvider.tsx`
