STATUS: DONE

# TBLK3S04 · Asking first

Rule 14: no search. `Dialog`, `FieldValue`, `people.list`, `useNamespacesOf`, `useFocusReturn`, `draftOf`/`formatMoney` and the browser's `bdi` are used as they are.
NOT FROM BLOCKS: none: it is no page and no block but one question for every operation, drawn from its declaration in the `Dialog` of `@erp/ui`.

## What is there

- `packages/runtime/src/render/OperationQuestion.tsx` (new, a chunk of its own): the question, and `askQuestion`, the runtime's own `parts.question`.
- `data/modules-run.ts`: hands `view` on; asks the rights once more before the question; a "no" brings a form back with its values; loads the form and the question itself (`ownParts`), for the person who pressed.
- `render/OperationsProvider.tsx`: gives the places where both are drawn (`windows`), draws the question over the form, hands `view` on.
- `names` of an arg: `check.ts` (refused on a param of a view), `catalogue.ts`, `tools/modules/catalogue.ts`, `ModuleFieldInfo`. `view` of `OperationRunOptions`.
- Texts `modules.question.*` (en, ar-XB).

## Done when

1. `pnpm test packages/runtime/test/modules/confirm.test.tsx`: `Test Files 1 passed (1)`, `Tests 55 passed (55)`. By the list of the brief:
   - the case of the spec: "Open" runs the removal with the id fixed by `value`: title "Remove Ada (ada@example.com)?", "Open" nowhere in the window, no call before the answer, then exactly one;
   - roles set by the page; an event with another row's name; a row of another id; an id nobody has; two of one name; no name; loading; failed; no right to read `members.list`; markup, another direction, 5,000 characters;
   - ours and not ours with and without `confirm` and `quiet`, each from the button and from a block; `typed` (name, only an id, no row, and a name that cannot be typed); `preview` pending before the catalogue is there, a row, an error with *Try again*, unavailable; way 1 with the view named, not named and not for this person; focus; Cancel, Escape, cross and click outside; form, question, no, form again, yes;
   - an operation somebody may not run comes to no question; every arg sent has its row (set, typed, left as it was, 5,000 characters followed by others).
2. `pnpm test packages/runtime/test/modules packages/blocks/test/modules.test.tsx packages/module-registry/test tools/modules` (holds views, rows and chunk): `Test Files 15 passed (15)`, `Tests 549 passed (549)`. In existing test files only cases were added; the helper `run-helpers.tsx` got optional options.
3. `tblk3.sh whole TBLK3S03`: exit 0. In this phase it only says "the whole run of TBLK3S03 is asked for by the gate of the review of TBLK3S04"; it does not show that run to be green.
4. `tblk3.sh static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`.
5. `tblk3.sh tests` with the paths of the brief: `Test Files 947 passed (947)`, `Tests 23952 passed (23952)`, `RUN-END exit 0 in 972 s`; `tblk3.sh ran tests` afterwards: exit 0.
6. `tblk3.sh shell`: `shell 329.84 kB, at most 330.14 (main 328.14 + 2, never over 350)`. 0.30 kB are left for the track.
7. `node tools/checks/module-catalogue.mjs`: `module-catalogue ok: 7 names for client, 2 names for staff, as declared`.

Not run, as the brief says: `pnpm verify`. No browser suite either, as the brief names none: layout, phone width and focus were tested in the simulated browser of the unit tests only, and nobody has looked at the window in a real one.

## For the reviewer

- A preview can come from the cache: a view read up to 10 s ago (`PREFETCH_STALE_MS`) is shown without being read again, an older one is shown while it is read again, and `ModuleOneState` does not say which. The button does not wait for that. Names and addresses are always read anew.
- While the question stands over a form, the form behind it says "Sending…", as since S03.
- The names stand on the answers of `people.list` and `members.list`; no operation of the catalogue declares `names` or `confirm` yet (S09), so all of it is tested with operations of the test.

Deviations:
- The form and the question are loaded by `modules-run.ts` and no longer by `OperationsProvider.tsx`: with a second loader in the shell the first load was 330.18 kB, 0.04 over the limit. `RunAround.parts` is optional now, `windows` is new.
- `Watched` moved from `OperationForm.tsx` into `render/Watched.tsx`, unchanged, because both windows need it.
- An operation without `row` and without `confirm` says "This will be done.", since there is no name for the text of the brief.
- More than the brief asks: two roles of one name show their ids; characters that turn the writing direction are shown as a replacement character; a held key and the second click of a double click are no answer; a name that cannot be typed from seeing it is asked for as the operation's label.
- The title of a row (way 1) is taken only from a column that holds text; with any other type the next way is used.
- Each choice of behaviour is a line in `docs/DECISIONS.md`.

Skipped: none
