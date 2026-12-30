STATUS: DONE

# TUP5S10 · The two switch screens

Built: the company's page `/settings/personal` (`apps/client/src/views/settings/personal.tsx`, a chunk of its own with `loadData`; who sees it is `personalSettingsParts` in `personal-access.ts`, asked by the menu, the loader and the page) and the staff's page `/personal-switch` (`apps/admin/src/routes/personal-switch/`: `page.tsx` reads and writes, `personal-switch-view.tsx` draws, `queries.ts` holds the four values and how a change makes them). Both have their menu entry "Personal changes" and their texts in the catalog.

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases apps/client/test/personal-settings.test.tsx 'personal settings page=14'`
   -> `tup5 cases: 26 cases of apps/client/test/personal-settings.test.tsx passed; personal settings page=14`
   `... cases apps/admin/test/personal-switch.test.tsx 'personal switch page=14'`
   -> `tup5 cases: 22 cases of apps/admin/test/personal-switch.test.tsx passed; personal switch page=14`
2. `pnpm test apps/admin apps/client/test packages/i18n/test packages/server-admin/test/personal-switch.test.ts packages/server/test/procedures/settings-module.test.ts`
   -> `Test Files 73 passed (73)`, `Tests 1128 passed (1128)`
3. `grep -c '^| TUP5 | TUP5S10 | (Built on' autobuild/UI_DEFERRED.md` -> `1`
4. `node autobuild/steps/tup5-checks.mjs surface` -> `tup5 surface: 196 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`
   The lines `Rule 14:`, `keepVisible and offFor:`, `For the chain session:` and `Verify:` are below.

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each `verify: ok`); both new test files with `--sequence.shuffle.tests` (48 passed).

Faults planted one at a time in the code and restored (file hashes equal before and after). All 26 went red in the end; one needed a stronger test:
- Company page: `expectedVersion` always null; the member list replaced; `share` drawn; the condition on `customize` dropped; the one on `settings.module` dropped; foreign ids lost when ticking; lost when unticking; a failed save that shows the new state; `configQuery()` not read again; the cache not through `ownCache`; a mark on an offered member; the limit as a copy; a save on opening; a switch that also sends `off_for`; no guard against a second click.
- Staff page: two of the four values swapped in what is shown; swapped only in what is sent; the three others sent as stopped; the confirm button enabled without a reason; the second reading left out; the answer given to another staff member; the page opened by `jobs.read`; the entry shown by `jobs.read`; no guard against a second click; the focus not given back.
- "The session not asked again before `set`" stayed green at first: in that case the state also differed, so nothing was sent for another reason. The test now answers the first with the state they saw, and the fault is red.

Seen in Chromium against a mocked API (not part of the suite, nothing left in the tree): both pages at 360 and 1200 px have no sideways overflow; axe finds nothing in the pages or the question, only landmark rules about the shell's frame. By keyboard: the question opens with the focus in the reason, Escape and a confirmed stop give the focus back to the row's button, a switch keeps the focus after its save, a removed member gives it to the head of the list.

The form rule, company page: (1) there is no form and no save button; opening and leaving sends no `set`. (2) A change sends one key with its value and version; the two lists are not part of it and stay as they were. (3) `settings.module.set` refuses a missing `value`, it is not read as an empty list. Test: "opened and left untouched it sends nothing, and a save never leaves a list out".
The form rule, staff page: (1) and (2) opening and leaving sends no `set` and changes nothing; the button of a question is the only way to one. (3) `personalSwitch.set` needs all four values; one left out is refused, not read as a stop. Test: "opened and left untouched it changes nothing, and a value left out is refused, not read as a stop".

Rule 14: nothing here is generic enough to search a package for. Reused: `Switch`, `Checkbox`, `Card`, `Dialog`, `Textarea`, `Badge` of `@erp/ui`, `ownCache` of `@erp/runtime`, `sameSession` of the console, `useFormat` of the operations page, `pageChunk` and `loadFresh`. No file was copied; `renderStaffOverFetch` of TUI19 was read as the pattern for the tests only.

keepVisible and offFor: of `keep_visible` the page shows the menu entries this admin sees, with their children, a checkbox each, because blocks have no name a person knows outside the builder; ids that are not in this menu are kept at every save, in their order, and counted in one line. Of `off_for` it shows the admin's own list, to whoever also holds `manageMembers`; all members are offered alike in the order of `members.list`, the page asks for nothing else, and a sentence says that being on the list tells nothing about what a person arranged. Somebody who left is "No longer a member" and can be removed. Both limits come from `field.maxItems` of the answer.

For the chain session: when TUI19 is in main, the entry moves to views/care/nav.ts right after Alerts, and the switch uses ConfirmCare (views/care/confirm.tsx)

Two users of one browser: the runtime's gap is repaired in `main` (`followOwner`, `leaveTo`, `onOtherUser`, `ownCache`), so it cannot show A's value to B here. Neither page keeps anything outside the query client and its own state, and both go when `me` names somebody else. Tested on both pages: B sees none of A's values, not at the first paint either, A's late answer reaches neither B's cache nor B's page, and a stop A confirmed is not sent once the page knows of B. What stays is the platform's own: a tab learns of B only at its next `me`; a click before that goes out under B's session, as on every page.

Deviations:
- `apps/admin/src/views/shell.test.tsx`: the case "does not take the manage names for the read names" gets the address `/personal-switch`, because an entry now has the permission `jobs.manage`. No other expectation changed; one case was added.
- `apps/client/test/page-data-chunks.test.tsx` has the new page as an entry, as the brief's third addendum asks. Its two calls have two error texts, so an entry may name the text of a call that fails alone (`failedPart`); the checks are the same for every page.
- When the settings cannot be read again after a save, the company's page says so and shows no switch, instead of the values from before.
- While the staff page's request is on the way the question cannot be cancelled, because the request cannot be taken back.
- The staff page has no route loader (as the operations page): it draws its loading state itself, and its answer is not kept after leaving.

Skipped: none.

Verify: exit 0 in 3060 s
