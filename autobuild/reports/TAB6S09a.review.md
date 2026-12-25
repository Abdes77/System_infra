# Review of TAB6S09a: the staff page "Tests of texts"

## Found and fixed

1. **High: "Stop" on a draft could never work.** Every draft row had a "Stop", but the engine ends only `running`, `waits` and `watching` (`packages/experiments/src/state.ts`): a draft is refused with `wrong_state`. The fake API of the test answered yes, so no check saw it. Now a draft offers "Start", an open test "Stop". Test: the moves offered in each of the five states.
2. **Medium: the refusal two staff members meet first was a bare code.** The engine asks for the state before the `rev`, so a test somebody else started or stopped answers `wrong_state`, not `changed_since`. The page said "The server refused this (code wrong_state)." and offered no "Load again". It now has its own sentence and the button. The builder's test case for `wrong_state` was changed for this; the general sentence is now proved with `too_many`.
3. **Medium: a false "No mail has been tested yet."** When the list could not be loaded again after a first draft was saved, the page showed the old empty state and no error. It now shows the error with "Try again", also above rows that are out of date. After a save the form closes when the list is there, so the empty sentence no longer flashes.
4. **Medium: things lost when a call fails.** "Load again" in the stop dialog threw the typed reason away: the dialog now stays, with the reason and the new `rev`. A dialog dismissed while its call was under way lost the refusal: it cannot be dismissed until the answer is there.
5. **Low: the focus was lost** after "Load again" when the button that opened the dialog was gone. The list takes it now.
6. **Low: a name over 200 characters** was answered with "Give the test a name.". The text now says 1 to 200 characters, and the form checks it before it asks the server.

Seven test cases were added and two expectations changed (item 2). Files: `apps/admin/src/routes/text-tests/{page,form,dialogs}.tsx`, `refusal.ts`, `apps/admin/test/text-tests.test.tsx`, `packages/i18n/locales/{en,ar-XB}.json`, one line in `docs/DECISIONS.md`. No path the builder was barred from was changed, and no frozen contract file, by the step or by this review.

## Run after the fixes

- `pnpm test --project browser apps/admin`: 14 files, 170 tests passed. `pnpm test packages/i18n`: 9 passed.
- `node autobuild/steps/tab6-checks.mjs phases`: typecheck, lint and check each exit 0.
- `node autobuild/steps/tab6-checks.mjs browser 15 e2e/admin/text-tests.spec.ts`: 1 passed, 7 s.
- The full `pnpm verify` was not run again (TAB6-common.md: the next step's run covers a reviewer's changes). The builder's `Verify:` line is of the code before these fixes.

The eight pictures under `.tmp/tab6/pictures/` were taken again, as the old ones showed "Stop" on a draft. As before, the rows of the list are made up. `scanBoth` on a list with rows found nothing. The temporary script was removed.

## Checked and right

The content sent to `check` and `create`, with a stored version in use too; words drawn as text; nothing asked without `experiments.read`; the lengths beside the fields against the server's rules; all 15 fault codes; the pictures beside the mock-ups; no copied file, so no row in `THIRD_PARTY.md` is due.

## Left as it is

- The engine has no way to discard a draft, so a draft nobody wants stays in the list.
- The builder's report still says under "Settled details" that a draft has "Stop"; item 1 replaces that.
- Words typed for a second mail are gone once the draft of the first is saved, as the form closes. The brief asks for one mail per test.
- In the pack `compact-dark-topbar` the red of the error texts looks weak on the dark card. It is the pack's token, used by every admin page, and the scan covers the light theme only.
