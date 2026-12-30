# Review of TUI19S10c: the catalogue of businesses

Two sentences of the page were wrong and are repaired. No guard, no call and no permission was wrong. The merge of main lost nothing. The staff journey was over its 52 s at the gate after the machine was restarted (60.1 s); it waits less now, reads the same, and takes 47 to 48.5 s in a run of its own.

Verify: exit 0 in 3469 s

One full run after the last code change, on a new `erp_test`, begun 04:26 UTC, nothing beside it, with typecheck, lint and check in it (log `.tmp/TUI19S10c-review-verify.log`).

## Found and changed

1. **Small: "because the catalogue could not be read" was not always true.** `finder.removals.add` answers `inUse: null` for a place id with a position in three cases (`isPlaceInUse`, `packages/server-admin/src/finder/removals.ts`): no release is in use, the release does not have the country, or its files cannot be read. After a mistyped country the page blamed the catalogue, and nobody would have looked at the country again. The sentence now names all three. Changed: `packages/i18n/locales/{en,ar-XB}.json`; the test compares it word for word. The beginning that the brief gives is unchanged.
2. **Small: the question "Put this business back?" said "The business is off the list" while it was still on it.** The undo of a change has "What is true afterwards:" above the same sentence; this question did not. Now it has. Changed: `apps/admin/src/routes/catalogue/removals-view.tsx`. The test was red before the change and is green after it.
3. **The six restore pictures** (`docs/pictures/TUI19/restore{,-start,-run}-{desktop,phone}.jpg`) were taken again and looked at. The moment stands once ("2026-12-24 02:59:16 UTC"). No cut text, nothing overlapping, no sideways scrolling. The other pictures of that run were not kept.

4. **The staff journey was too slow for its limit.** Two causes were waste, and both are gone. No state, reading or assertion was left out and no limit was raised.
   - `scan` (`e2e/a11y/scan.ts`, unchanged) waits a fixed 500 ms before each of the 24 readings. `standsStill` in `e2e/care-pages.ts` waits for the condition behind it: 50 ms and two frames without a change of the document, every finite animation and transition over, fonts and pictures loaded, the chosen language in place, asked again until all of it holds at once. Then come the same `findings` and the same `expect.soft`.
   - **Endless animations** (spinner, skeleton) cannot be waited for. While one runs, or the document keeps changing, the reading waits the whole 500 ms as before. An animation that does not end, or a font or language that is not there after 10 s, is a failure with its own words.
   - `e2e/plan-pages.ts` has an optional last parameter for the reading in `scanEverywhere`, `scanOpen`, `scanTwice` and its own `readPhone`. The default is `scan`, so a caller that names none does what it did.
   - The journey opened the change sets by their address, which loaded the whole console again (about 2 s). It now goes through the menu and the tab. That this one address opens directly is no longer seen by the journey; it was no proof of its own.

`docs/DECISIONS.md` has three new lines at its end. No path the builder was not allowed to change was changed, and no frozen contract file.

## Is the new wait as strict?

- **Compared in the same reading:** axe right after the new wait, then 500 ms later, axe again. Passes, violations and undecided results had the same number of rules and nodes, and place, size, colours, opacity and text of every element were the same. In the full run with 78 readings: 78 of 78 the same. After that run the order inside the wait was changed once more to save time; the final form was compared in the 24 readings of the suites: 24 of 24 the same. Examples, passed nodes both times: `catalogue` desktop 455 and phone 351, the drawer `waves-new` 384 and 380, the dialog `restore-start` 420 and 420.
- **Planted faults, taken out again** (too little contrast, by a style in `apps/admin/index.html`): in English only on `alerts`, in the test language only on `waves`, in open dialogs (`waves-new`, `restore-start`), and one on `tenants` that only comes to its full strength with a 350 ms animation. The journey went red with 7 findings. The fixed 500 ms gave the same 7 with the same number of nodes (9, 8, 8, 10, 20, 3, 3); with no wait at all the animated one showed 5 nodes of 20. The final form was red at the same 7 readings.
- **The wait alone, on small pages** (final form): still 77 ms; endless animation 587 ms; 700 ms with 200 ms delay 976 ms; one animation begun by the end of another 583 ms; changes without end 574 ms; changes for 250 ms 387 ms; an animation of 30 s and a language not in place: red after 10 s. This found a mistake in my first form (it never noticed a change of the document), which is repaired.
- **What it does not know:** a request that is still running and shows no sign of loading on the page. The fixed wait would have caught an answer within 500 ms. No reading showed such a case, and the journey asserts the content before each reading.

## Seen and left

- **Room in the staff journey: about 3.5 s of its 52 s** in a run of its own on this machine, whose speed changes by 10 percent and more within the hour. The 47 s aimed at were met by one of the four first runs on a fresh database (46.9, 47.7, 48.0, 48.5 s). The next thing to save, not taken because `scan.ts` stays as it is: `AxeBuilder.analyze` opens a second, empty page for each reading (about 0.3 s, so about 7 s in all), which it does not do in its legacy mode; the staff pages have no frames that would need it.
- `ConfirmCare` counts the most characters of a reason in UTF-16 halves, the server in characters: a reason of more than 250 emoji is refused in the question although the server would take it. It refuses too much and never too little, and the part belongs to the other pages too.
- When the browser's Back leaves a part while a change is being sent, its result is not said; it stands in the list afterwards.

## The merge of main, d9a6fbba0

Nothing of main's was lost.
- Compared with a new automatic merge of the same two parents, only the four conflict files differ. No file differs from main that the track had not touched.
- Against main, `apps/admin/package.json`, `pnpm-lock.yaml`, `autobuild/FINDINGS.md` and `docs/DECISIONS.md` have added lines only (1, 21, 1, 92) and no removed one. `@erp/money` and `@erp/scheduling` both stand in the first two.
- Against the track, one line of `docs/DECISIONS.md` (K1, `feed.expire()`) differs: main had added "Replaced on 24 December 2026" to it, and main's form stands.
- `.dependency-cruiser.cjs`, `apps/admin/src/api.ts` and the two catalogs were merged by git without a conflict; the track's additions to the first two stand beside main's text.

## What was run

- The step's component tests with `alerts`, `tenant-restore` and `tenant-restore-run`: 7 files, 355 tests passed.
- **27 guards taken out one at a time, each made a test red, each was put back:** the `content` of the question; reading again after putting into use and after an undo; `previous` equal; the three gates of `advertising.manage`; no answer told as a refusal; the guard of Save; the tone and the words for `inUse` false and null; the sentence about the next import; a half position dropped; a button for `change: null`; the row's id sent in place of its change; files gone; null drawn as 0; `canUndo`; the kind of the filter; a row on two pages; the focus on a refused field; the missing position in the question; 60 releases with none in use; the two guards of `ConfirmCare`; the moment twice in UTC.
- The staff journey in its final form, each run on a fresh database:
  - three times by one run with `--repeat-each=3`: 48.0, 40.5 and 41.4 s, all passed;
  - alone: 47.7 and 46.9 s, and once more after the full verify 48.5 s, "12 states scanned". Before this repair, on the same machine since its restart: 56.6, 57.0 and 60.1 s.
  - An earlier form of the repair, without the way through the menu, took 52.7 s once and 50.9 s once, so it was not enough by itself.
- With `CARE_FULL=1`: passed, 88.8 s of the test's own 120 s, "13 states scanned". The run with the pictures was made before this repair and before change 2, whose question the journey does not open.
- A browser test of my own against the REAL staff server, at phone width, deleted again:
  - Putting a release without files into use: 422 `files_changed`, said as such, nothing sent again.
  - A business taken out, refused as `already_removed`, completed with its record, put back twice: first the completion went and the entry stayed, then the entry was gone. The changes showed each of it.
  - No control of the page, the drawer or the four questions is under 44 px, no sideways scrolling. The three controls of the console's frame that the builder names are smaller, as before.
- `pictures` (again after this repair): 26 pictures, 2066.34 kB. `views`: 3 views. `lazy`: 11 marks outside the first load.
- Every `fc.assert` in the named folders is awaited, returned or the body of an arrow function. The two that are not are text inside a test of that very rule (`tools/checks/test/floating-promises.test.ts`).

## Every form of this step, asked again and run

1. **Opened and saved untouched.** The drawer sent nothing (0 requests in the real browser) and marked the place id and the reason. The server refuses the same call with `required`, so there is no default to compare. The three questions with a reason cannot be answered while it is empty.
2. **An edit saved untouched.** No form edits a stored row. A completion is a new call, and the server keeps the reason of the row.
3. **A missing member.** In `removals.add` missing ids mean "not given" and a missing position "nobody looks"; both are said before sending. In `changes.list` a missing kind means every kind, which is what the choice says. `activate` and `undo` always send every member.

State kept on the client: React state and the query cache, which `followStaff` clears; nothing in localStorage.

## Read

- For the repair of the journey: `e2e/a11y/scan.ts`, `e2e/plan-pages.ts`, `e2e/care-pages.ts`, `e2e/a11y/staff-care.spec.ts`. Only `e2e/care-pages.ts` imports `plan-pages.ts`.
- All of `apps/admin/src/routes/catalogue/**`, `views/care/{confirm,keep-focus}.tsx`, `views/page-parts.tsx`; the changes in `views/care/{nav.ts,routes.tsx,restore/**}`, `e2e/**`, the catalog and `docs/DECISIONS.md`; `apps/admin/test/catalogue.test.tsx` and the changed tests.
- `packages/api-contract-admin/src/finder.ts`, `packages/server-admin/src/finder/{catalogue,changes,removals,kinds,note}.ts`, `packages/server-admin/src/procedures/finder.ts`, `holdsPlace` in `packages/server/src/finder/catalogue/reader.ts`.
- All callers of `bothZones` and `momentWords`, `dayAgo` and `seedHealth` in the journey, `useUndo`, `refusalsOf` and `validateCatalogueSearch`.

Nothing was copied from elsewhere and no package was added, so `THIRD_PARTY.md` needs no row.
