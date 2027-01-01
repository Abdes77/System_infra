STATUS: DONE

# TBLK3S03 · The small form

Rule 14: no search. `SettingField`, `Dialog`, `useFocusReturn`, `useNamespacesOf`, `currencyDigits` and `issuesOf`/`problemOf` are used as they are; no form library.
NOT FROM BLOCKS: none: it is no page and no block but the one general form of every operation, drawn from the description of its args with `SettingField` in the `Dialog` of `@erp/ui`.

## What is there

- `packages/runtime/src/render/OperationForm.tsx` (new, a chunk of its own): `OperationForm` (args, names, starting values, problems, `busy`, `onSubmit`, `onClose`; knows no run) and `askForm`, what `OperationsProvider` gives as `parts.form`.
- `render/window-class.ts` (new): the class of the window; `ModalHost.tsx` uses it.
- `data/modules-run.ts`: the form may stay open (`link.stays`); a refusal is put into words per arg and above the button; one value for a list and `null` for a required field are settled here.
- `render/OperationsProvider.tsx`: gives `form`, draws it, returns the focus (`useFocusReturn`). A `parts` prop replaces parts of the same name.
- Texts `modules.form.*` (en, ar-XB); `@erp/money` as a dependency of `@erp/runtime`.

## Done when

1. `pnpm test packages/runtime/test/modules/form.test.tsx` (run with run.test.ts and modal.test.tsx): `Test Files 3 passed (3)`, `Tests 203 passed (203)`; form.test.tsx holds 32 cases. Every kind of field drawn and read; asked, required and bound args; a refusal at a field, at a list entry (`roleIds.0` and `roleIds.<id>`), at no field; a lost answer and *Try again* with the same `commandId` and values; closing with and without typed text; focus at opening, refusal and closing; the phone class; `ar-XB`; hostile value and refusal shown as text.
2. `pnpm i18n:test-language` leaves no change (checksum of ar-XB.json the same before and after: `ar-unchanged`). `run.test.ts` and `modal.test.tsx` are unchanged (`git diff -- packages/runtime/test` is empty; form.test.tsx is new).
3. On the final code, one after the other:
   - `tblk3.sh static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`.
   - `tblk3.sh tests` with the paths of the brief: `Test Files 807 passed (807)`, `Tests 20288 passed (20288)`, `RUN-END exit 0 in 778 s`.
   - `tblk3.sh shell`: `shell 329.66 kB, at most 329.81 (main 327.81 + 2, never over 350)`. `modules:form`, `operation-form` and `modules:run` are only in `OperationForm-*.js` and `modules-run-*.js`.

Not run, as the brief says: `pnpm verify`. No browser suite: the brief names none (the gallery page and e2e are S11's).

## For the reviewer and the next steps

- **0.15 kB of the first load are left** for the whole track (this step took 0.26 kB).
- S04: a "no" to the question ends the run and the form closes with it. To bring the form back with its values (S04's brief), go back to `link.stays.refused({ args: {}, other: [] })` in the loop of `proceed` in modules-run.ts; the fields keep what was typed. The question stands over the form while it says "Sending…".
- A `CONFLICT` of an operation with a row version leaves the form open with "look at it, then decide anew"; a second send carries the version of the press and is refused again. The person closes and presses anew.
- Bound args that are not asked are sent without being seen in the form; S04's question shows them.

Deviations:
- `apps/portal/vite.config.ts` (not under "Owns"): `apps/portal/test/built-texts.test.ts` failed, because the portal's build held `modules-run.ts` and through it the module declarations (member texts such as `audit:entries.*`), which was so before this step by the imports; the new form added to it. The portal's build now has an empty stand-in for the run and the form: its client calls no procedure by name, so no press gets there. The test is unchanged.
- A bound value that does not fit its field is refused only where a form is drawn (then for all args). A run that asks nothing leaves the shape to the server: `run.test.ts`, which must pass unchanged, binds text to boolean args.
- After a lost answer the form closes and *Try again* stands in the message as before: its button could not be reached under the modal window, and the form's own button would be a second command.
- A connection gone at the press of the form's button is said in the form, which stays.
- Each is a line in `docs/DECISIONS.md`, except the portal's, which is described here and in the comment of the config.

Skipped: none
