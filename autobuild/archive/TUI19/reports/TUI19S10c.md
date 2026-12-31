STATUS: DONE

# TUI19S10c: the catalogue of businesses: put into use, changes, removed businesses

`/catalogue` stands in the staff console with its three parts, opened from the menu entry "Business catalogue" for `advertising.read`. No server procedure was missing, and no server file was changed.

## Done when

1. Full verify, run once after the last code change, on a new `erp_test`, nothing beside it (log `.tmp/TUI19S10c-verify.log`, last line `exit 0 in 2886 s`; 2392 test files passed, 34 skipped; 97523 tests passed, 63 skipped):

Verify: exit 0 in 2886 s

2. `pnpm test --project browser apps/admin/test/catalogue.test.tsx apps/admin/test/alerts.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`: 5 files, 174 tests passed; 87 of them are `catalogue.test.tsx`. They hold:
   - Releases: every state with its button or the reason why it has none; null figures; the question with both releases; the `content` of the row shown at the opening although the list changed behind it; `previous` equal; `changed_since`, `files_changed`, `not_ready`, `invalid_release`, `NOT_FOUND`, `FORBIDDEN`, each with the list read again and one call.
   - Changes: both kinds, an unknown kind and values of another form as text, the filter, "Load more" with the focus kept, an undo and each of its refusals, no button without `canUndo`.
   - Removed businesses: the three answers of `inUse` word for word; `false` and `null` never say "hidden now"; place id alone, record alone, all; every check of the form; `already_removed`, `cannot_join`; a completed row; putting back; no button for `change: null`.
   - `advertising.read` alone reads all three parts and finds no button that writes. Without it there is no menu entry, no call, and the page names the missing permission.
   - Each of the four writing calls once on the real client with `fetch` faked (path, input, message) and on two fast clicks. For putting into use and for taking out also while the dialog and the drawer fade; undo and putting back use the same `ConfirmCare`, without a fade test of their own.
3. `finder_canary_missing`: a test in `alerts.test.tsx` with the server's own title and text and no link. The page showed it right already; only the test is new.
4. The faults found by the review of S02a. I took each guard out, saw the test go red, and put it back:

   | Taken out | Red |
   | --- | --- |
   | Point 1, `data-slot="page-title"` | 1 test |
   | Point 3, the guard of Save in `removals.tsx` | 1 test |
   | Point 4, `ConfirmCare` replaced by the bare dialog, form / releases | 6 / 15 tests |
   | `useKeepFocus` in releases / changes / removals | 1 / 1 / 2 tests |
   | The `content` taken from the list and not from the question | 1 test |

5. The browser (`pnpm test:e2e e2e/a11y/staff-care.spec.ts`; every run builds `erp_e2e` new, so each stands alone on a fresh database):
   - Alone: passed. "Browser seconds: 46.1 (at most 52)", "12 states scanned". The page's part takes 2.6 s, 2.0 s of it the scan.
   - `--repeat-each=3` in one run: 3 passed (49.6 s, 45.4 s, 44.2 s).
   - `CARE_FULL=1`: passed in 104 s, "13 states scanned", no serious or critical finding in the four combinations.
   - **Not every run was under 52 s.** See "The seconds" below.
6. Pictures: "26 pictures, 2090.73 kB" (at most 2800). I looked at both new ones: no cut text, nothing overlapping, no sideways scrolling. The first phone picture had the table of countries cut at the edge, so the countries are now a list of labelled figures. By a spec that I deleted again I also looked at the other two parts, the two questions and the drawer with its refusals, at both widths, and scanned them. No control of the page or of a dialog is under 44 px on the phone. Three controls of the console's own frame are (menu button, language, account): they were there before and are not in this step.
7. The other checks of the step: `views` "3 views get everything by props"; `lazy` "11 marks outside the first load"; `verify.mjs --only typecheck`, `lint`, `check`: exit 0. The search for `fc.assert` finds no new one.

`tui19-checks.mjs report TUI19S10c` was not run: it reads this report, and nothing is run after it.

## The seconds

| Runs of the journey | Seconds |
| --- | --- |
| The page as a second test, `restore-start` still in `fourTimes` | 54 (too long) |
| As it is now, before the machine was started again | **53.6 (too long)**, 50.9 |
| As it is now, after it, nothing beside it | 48.5, 47.3, 46.1, and 49.6, 45.4, 44.2 |

- As the brief says, `restore-start` left `fourTimes`, which is empty now. No state left the list and no limit was raised.
- On a slower machine the check `seconds` can go red again without a change of the code. The same holds for the full run: 104 s of the test's own 120 s.

## Every form of this step

1. **Opened and saved untouched.** The drawer sends nothing: it marks the ids and the reason. The server refuses such a call too, so there is no default to compare. The questions with a reason cannot be answered while it is empty.
2. **An edit saved untouched.** Not applicable: nothing here edits a stored row. An entry is completed by a new call, which the server joins.
3. **A missing member.**
   - `finder.removals.add`: a missing place id or record means "not given", a missing position means "nobody looks". The form leaves out only what is empty; a half-typed position or record is refused, and the question says that no position was given.
   - `finder.changes.list`: a missing kind means every kind, which is what "Every kind" says.
   - `finder.catalogue.activate`: every member is required and always sent.

**State kept on the client (order 387).** Only React state and the query cache, which `followStaff` in `staff-session.ts` clears when the staff member changes. Nothing in localStorage. The part and the chosen kind stand in the address.

## The two repairs

- **The moment said twice in UTC.** `bothZones` gives no second reading when the zone is UTC, and the new `momentWords` puts it into words for the questions and the run. Test for both cases in `tenant-restore-run.test.tsx`. One existing assertion there expected the double sentence; it now expects the moment exactly once.
- **Midnight.** The journey takes one "today" at its start for the rows it writes and the days it looks for. The rows of 3 and 60 days ago stay inside the 30 and 90 days that the server asks for after midnight. No run was made across midnight.

## Searched and used (rule 14)

Used from the repository: `ConfirmCare`, `useKeepFocus`, `LoadMore`, `StaffPage`, `PageState`, `FormDrawer`, `Field`, `issueKeys`, `useFormat`, `useStaffName`, and the test helpers of `care-support.tsx`. Nothing from outside qualified: these are screens over our own contract. Nothing was copied, no package was added.

## Files

- New: `apps/admin/src/routes/catalogue/**`, `apps/admin/test/catalogue.test.tsx`, `docs/pictures/TUI19/catalogue-desktop.jpg`, `docs/pictures/TUI19/catalogue-phone.jpg`
- Changed: `apps/admin/src/views/care/{nav.ts,routes.tsx}`, `apps/admin/src/views/care/restore/{moment.ts,restore-view.tsx}`, `apps/admin/src/views/care/restore/run/{past-view,run-view,start-view}.tsx`, `apps/admin/test/{alerts,tenant-restore-run}.test.tsx`, `packages/i18n/locales/{en,ar-XB}.json`, `e2e/{db.ts,care-pages.ts}`, `e2e/a11y/staff-care.spec.ts`, `docs/DECISIONS.md` (8 lines at the end)

## Skipped

- No step of the brief was left out.

## Closing block

Deviations:
- The page is a `test.step` of the journey and not a second test. It was built as a second test first; the second sign-in and page load took seconds that the 52 s do not have.
- When no clear answer comes (the connection broke), the page says that nobody knows whether the change was made, and reads the lists again. The brief does not name this case.
- The kind chosen in the changes stands in the address (`&kind=`), a small addition.
- `apps/admin/test/tenant-restore-run.test.tsx` and the restore views were changed for the UTC repair, which the brief asks for.

Plan changes needed:
- none

Browser seconds: 46.1 (at most 52)

For the chain session:
- The staff journey has 2 to 8 s of room on a quiet machine and none on a slow one. A further screen in it needs a faster scan first (0.5 s of waiting in every reading).
- The pictures of the restore pages in `docs/pictures/TUI19` still show the moment twice, and no older picture has the new menu entry. The step owns only its two pictures, so I left the others as they were.
- The run was interrupted at about 01:25 UTC. The machine had been started again; no row of the test was left in `erp_e2e`, and all results above but the two marked "before" are from after that.
- Two commits of the hand-over (`602b8f77b`, `fb063e284`) were made on the branch while this step ran, not by this step. They hold files under `autobuild/handoff` only; the later one fell into the verify and changed no code. `unfinished.patch.gz` in it is now older than the working tree.
- `autobuild/state.json` was already modified when the step began; this step did not edit it.
