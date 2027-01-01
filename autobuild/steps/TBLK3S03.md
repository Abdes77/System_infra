# TBLK3S03 · The small form

## Outcome

An operation that needs something from the person asks for it in a small form: a dialog, on a phone the whole screen. A refusal stands at its field and what was typed stays.

## Read

- autobuild/SPEC.md Q60.42; docs/design/part-60.md section 4.3 (steps of `run`), 4.4, 4.9 (the row on forms and errors)
- from TBLK3S02b: packages/runtime/src/data/modules-run.ts, render/OperationsProvider.tsx
- packages/ui/src/components/setting-field/{index,types,draft}.ts and the props of setting-field.tsx; apps/client/src/views/settings/module-settings/source.tsx lines 1 to 46 and form.tsx lines 89 to 94 (how a field gets its texts and its problems)
- packages/runtime/src/render/ModalHost.tsx, render/opener.ts; packages/ui/src/components/page-parts/form-drawer.tsx (asking before typed text is lost); packages/i18n/src/key-namespaces.ts

## Owns

- packages/runtime/src/render/OperationForm.tsx (new), render/window-class.ts (new: the class of the window, taken out of ModalHost.tsx, which then uses it), the place in OperationsProvider.tsx and modules-run.ts where the form is given (`parts.form`: AppRuntime.tsx gives no `parts` today; the form is loaded with its first use); packages/runtime/test/modules/form.test.tsx (new)
- packages/i18n/locales/{en,ar-XB}.json, `modules.form.*`; docs/DECISIONS.md

## Do not change

- packages/ui/src/components/setting-field/**: an existing part, used as it is. The block `settings` and TUI08's page are TBLK4's.

## Interfaces

**What the form is made of** (blocks first): it is no page and no block but the one general form of every operation, drawn from the description of its args with `SettingField`, in the `Dialog` of `@erp/ui`. No operation gets a form of its own, now or later: TBLK5 and TBLK6 draw it too, so `OperationForm` takes the operation's `args`, the names to ask, starting values, problems and `onSubmit`, and knows no run. The report says `NOT FROM BLOCKS: none` with this reason.

- **Which args**: those in `ask`, and each required one that has no value (required: its field is not `nullable`), in the order of the declaration. Bound args that are not asked are not shown here; the question shows them (TBLK3S04). An asked arg with a value starts with it. Nothing to ask: no form.
- **Values.** A bound value of another shape than its field: one single value for a field that takes several becomes a list of one (an operand holds no list), `null` for a required field counts as no value, anything else that does not fit is a refusal ("not available", with a warning in the console that names the arg and never the value).
- **Before sending** the values are read with `valueOf` and what cannot be read stands at its field; money through `currencyDigits` of `@erp/money`. The server decides everything else.
- **A refusal**: `issues[].path` (`email`, `roleIds.0`, or `roleIds.<role id>` as `members.*` answer) goes to the arg of its first part, with the text the entry's `errors` has for `VALIDATION:<issue code>` (the one form of TBLK3S02b, read with the same function from the raw error), else of the problem code, else the general one; an issue at no asked arg and any other refusal stand above the buttons. The form stays open with every value, the focus goes to the first refused field. Sending again is a new press (a new `commandId`), but *Try again* after a lost answer is the same one.
- **While it is sent** the button says so and nothing can be sent or closed. Closing with something typed asks first. `Escape` and the cross close, which ends the run with `cancelled`. The focus goes back to the button that opened it, also when the page was drawn again (`useFocusReturn`).
- The title is the operation's label, below it its help text; the button is the label. Texts of the fields: the keys under `shell:moduleSettings.field` and `.problems` that exist already, no second set. The namespaces of the operation's own keys are loaded before the form is shown (`useNamespacesOf`).

## Done when

- `pnpm test packages/runtime/test/modules/form.test.tsx`: every kind of field is drawn and read; asked, required and bound args as above; a refusal at a field, at a list entry, at no field; a lost answer and *Try again* with the same `commandId` and values; closing with and without typed text; the focus at opening, at a refusal and at closing; the class of the phone's whole screen; `ar-XB`; a hostile text as value and as refusal is shown as text
- `pnpm i18n:test-language` leaves no change; run.test.ts and modal.test.tsx pass unchanged
- `tblk3.sh static`, `tests` and `shell` exit 0 (the form is in no file of the first load)

**Existing code first** (builder rule 14): the fields are `SettingField`, the window is `Dialog`, the focus is `useFocusReturn`; no form library beside them and no search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/runtime packages/i18n packages/blocks packages/blocks-staff packages/builder packages/site packages/ui apps/admin apps/client apps/portal apps/workspace packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB. 0.41 kB is left for all steps together, so code and texts of this step go into chunks that are loaded when they are used. The limit is never raised; what does not fit makes room in what the track itself added.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** **This step carries the whole run of TBLK3S02a, S02b and S03**: `ab.mjs pause`, the gate of its review, `tblk3.sh publish TBLK3S03`, `ab.mjs resume`, and TBLK3S04 is built meanwhile; the gate of the review of TBLK3S04 asks for it.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work. Use the form with the keyboard alone and as a screen reader hears it (names, errors tied to their fields, the message that it is sending). Can a value the person never saw be sent from the form? Can one press send twice? Is anything of the form particular to one operation? Changes of an earlier try of this review may be committed already: read `git log -p <the commit under review>..HEAD -- packages apps tools e2e docs` too.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- The question before the run (S04); what is shown after it (S05); the field `pick` (TBLK5).
