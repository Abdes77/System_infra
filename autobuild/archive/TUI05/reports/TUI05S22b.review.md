# TUI05S22b review (R22b)

Verdict: good after the repairs below. No frozen file changed, nothing copied, no text of the catalog changed.

Verify: the shared full verify named in the step's report ran after this review, on the reviewed files.

## The joint with S22's review

`entry.tsx` and `parts.tsx` read line by line against `HEAD~1`: every repair of S22's review is there (`me.get` at the opening and on coming back, late answers, role names, no `dir="auto"` on problem lines). One thing had got weaker: a role id that is no text would have thrown in `Issues`; mended.

The red test ("the answer the builder keeps goes with the person who asked") reads what the element `proposal` is drawn from: proposal, base and request for the person who asked, `null` for the next one. No product code for it.

## Found and mended

1. **High. "Loses its tags" and "needs a function that is switched off" did not say what they are about** ("item: the field loses its tags…"). The server names these two by `ops.<n>`, counted in the list the model wrote, left-out operations included. New `atObjects(issues, ops)` in `issues.ts` turns that into the object.
2. **High. What was half typed in a form of the open section was lost when the answer arrived** (new field, new record type, menu item, role, version note). The section now stays mounted behind the proposal: `inert`, invisible, without height. With `display: none` the visual editor measured itself as `NaN`, so it keeps its width; run in a browser.
3. **Medium. "Its name now" was false for an object changed twice**, and for one the proposal itself adds: it gave the name the operation before would give. It is the draft's name now. When only the name in another language changes, the line is left out (it showed the same name twice).
4. **Medium. A proposal that came while `me.get` failed stayed for the next person.** It goes as soon as it is known who is signed in, and so do kept words and, on coming back to the tab, an open drawer.
5. **Medium. A long name without spaces made the page 1,536 px wide at 1280 px.** `wrap-anywhere` in the view and in the problem lines.
6. **Small, seen in the pictures.** Wrapped lines could not be told from the next item: the two lists have markers. Sentences of the catalog in the list follow the language of the screen (as in S22's review). A page with 121 new texts gave 121 names: now `block "Text" ×121`. A change of nothing drew an empty list. A problem at a block that cannot be found says "unknown type", not `""`.

Tests of the step changed: "no editor on the screen" is now "the editor is there, but inert" (item 2), and the second line of the "bring back" test has no "Its name now" (item 3). New tests for items 1 to 4 and for the number, the empty list and the other language in item 6; item 5 and the markers have only the browser run and the pictures.

## Asked by the task

- **Operations against lines:** the order and number of lines are those of the operations, for every kind, one object several times, unknown and malformed operations (throw-away test) and 60 operations.
- **Text only:** HTML, Markdown, links, `$t(…)`, `{{…}}` and direction marks stay text.
- **Locked:** sections, "Preview", "Discard draft" and "Publish" are disabled; the builder has no keyboard shortcuts of its own, and Ctrl+S, Ctrl+Z and Delete did nothing. Waiting edits are sent before the question. No draft write in any test; in the browser the draft stayed not open, rev 0.
- **Focus:** heading, then "Discard", then "Change the request"; "Discard" gives it to "Describe it".
- **Draft changed by somebody else meanwhile:** the view says nothing of it and compares with the draft it was made on, so "Its name now" can be older than the stored one. The notice is S24's.
- **Form rule:** the view saves nothing; an untouched "Discard" sends nothing.
- **Browser** (globex, light, 1280 and 390 px, `en` and `ar-XB`; several changes, problems of all four groups with details open, 60 operations with long names, nothing proposed): no serious or critical finding, no sideways scroll. Nothing in local or session storage.

## For S24 (built on this now)

- No signature changed. New: `atObjects(issues, ops)` in `issues.ts`; use it wherever the server's issues are read ("Ask again with these problems" too).
- **After an apply the section must be mounted anew** (a `key` on `<section.Component />` in `Builder.tsx`): the menu item form starts from the old object, and its "Save" would write the old name, page and roles over the proposal's. After "Discard" it must not be.
- The section lies in `data-slot="builder-section"`, `inert` while a proposal is open: a test that expects the editor gone from the page has to look for `[inert]`.
- `ProposedChange.oldName` is always the draft's name.

## Open

- `me.get` fails at the question, the question itself works, another person signs in in another tab and `me.get` works again at the answer: the proposal counts as theirs. Read, not run.
- When the view's chunk cannot be loaded, the focus is on nothing; the alert is announced.
- A proposal that arrives while the preview is open unmounts the preview; what was typed in the preview is gone.

## What I ran

All through `tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh R22b …`, on the final code (after the browser runs and the bundle report only tests changed):

- `vitest run packages/builder/test/assist`: exit 0, 6 files, 223 tests.
- `vitest run packages/builder apps/client/test/page-data-builder.test.tsx apps/client/test/builder-access.test.ts apps/admin/test packages/i18n/test`: exit 0, 67 files, 1,031 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `playwright test e2e/builder-flow.spec.ts`: exit 0, 1 passed.
- `pnpm bundle:report`: exit 0; shell 322.71 kB (target 350), `builder` 29.52 kB, `AssistPanel` 2.61 kB, `ProposalView` 2.58 kB.
- `tui05-checks.mjs titles … 77-81 95`, `asserts TUI05S22b`: exit 0. No bare `fc.assert(` in `test/assist`.
- Throw-away: the browser probe with pictures (the first run found item 5, the second the `NaN`, the third passed clean), a test of odd operations.
- 32 faults, one at a time, in the throw-away copy: 30 turned a test red. The two that did not (a left-out operation in `atObjects`, `me.get` at the opening) got tests and are red now.

Not run: the full verify (shared run); the staff app in a browser.

## What I read

RULES, ahead-rules, the brief, SPEC C1 to C5, the builder's report, the reviews of S21 and S22, the brief of S24; all of `packages/builder/src/assist` (`held.ts` in part), `Builder.tsx`, `store.ts`, `sections.ts`, `source.ts` (part), `PageEditor.tsx`, `PuckEditor.tsx`, `FieldForm.tsx`, `SchemaEditor.tsx`, `NavEditor.tsx`, `ThemeEditor.tsx`, `RolesEditor.tsx`, `useRebased.ts` (parts); `panel.test.tsx`, `proposal.test.tsx`, `logic.test.ts` (part); `packages/server/src/ai/builder-help.ts` (the judge and its paths), the contract of `aiBuilder`, `packages/config/src/ops.ts`; `e2e/a11y/{scan,state}.ts`.


*Orchestrator, 24 December 2026:* this review was made before the step came onto the branch, by an agent that had not seen the building. The commit of the step, b10cf2701, holds the reviewed state with its repairs: all 11 files outside `autobuild/` and `docs/DECISIONS.md` were compared byte by byte and are the same.
