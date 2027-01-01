# TBLK3S03 · Review of the small form

Five problems found, all repaired, each with a case in `packages/runtime/test/modules/form.test.tsx` that fails on the code under review.

## Found and changed

1. **Medium: the focus was lost after a press outside the form.** With something typed, a press beside the window asks "Close without sending?". After "Keep editing" the focus was on `body`, and keys no longer reached the form. Seen in Chromium with the mouse and by touch. The place was read when the question opened, and by then the press had taken the focus away. `OperationForm.tsx` now notes the place as the focus moves, as `form-drawer.tsx` does.
2. **Medium: a refusal by the contract's own schema did not stand at its field.** A text that is too long is answered with `BAD_REQUEST`, with each path as a list. `issuesOf` reads only `VALIDATION`, so the form said "This could not be done." above the button and named no field. `refusalOf` in `modules-run.ts` now reads it as a `VALIDATION`. `BAD_REQUEST` without issues keeps the general words. Line in `docs/DECISIONS.md`.
3. **Low: of several refusals of one arg only the first was said.** All are said now, each text once.
4. **Low: a run could hang for ever.** When the form was taken away with its page while a call was under way, and the call was then refused, the run waited for a form nobody could see. It now ends as `cancelled`.
5. **Low: a form could begin with what was typed in the one before.** This needed a second form in the same turn in which the first closed. Each form is now drawn anew (a `key`).

## Checked, nothing to change

- **Keyboard and screen reader**, in Chromium through a temporary page that is removed again: the order of `Tab`, `Enter`, `Escape`, the names of all controls, the error tied to its field, the status "Sending…", the focus at opening, at a refusal and at closing. At 375 points the form fills the screen without scrolling sideways.
- **A value the person never saw:** what does not fit its field is refused before the form opens; unreadable text blocks sending, and the older readable value is not taken instead. Bound args that are not asked are sent without being shown in the form, as the brief says; S04's question shows them.
- **One press, two sends:** not possible. The guard holds before the button is drawn as busy, and is lifted only by a refusal.
- **Particular to one operation:** nothing. `OperationForm` knows no run.
- **Deviations of the builder:** closing the form after a lost answer, and the empty stand-in in the portal's build, are sound. No contract file and no file of `autobuild/steps` was changed.

## For later steps

- The form is drawn beside the pages, not in one. By reading the code, the browser's Back changes the page under it and leaves the form open. The brief does not settle this; S10 and S11 should look at it.

## Commands, on the final code

- `pnpm test` of form.test.tsx, run.test.ts and modal.test.tsx: 3 files, 209 tests passed (38 in form.test.tsx).
- `tblk3.sh static`: typecheck, lint and check exit 0.
- `tblk3.sh tests` with the paths of the brief: 807 files, 20294 tests passed, `RUN-END exit 0`.
- `tblk3.sh shell`: 329.68 kB, at most 329.81.
- `pnpm i18n:test-language`: no change.
- `pnpm verify` was not run: the brief says nobody in this step runs it.
