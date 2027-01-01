# TBLK3S10 · Break it

## Outcome

Somebody who did not see the track being built has tried to make it act twice, act unasked, act for the wrong person, say something untrue or fall over; what gave way is repaired with a test.

## Read

- autobuild/SPEC.md, whole; docs/design/part-60.md section 4.3 (`run`), 5 (the table); docs/design/part-60-review.md M2
- `git diff --stat origin/main...HEAD -- packages apps tools`, then the files of packages/runtime/src/data/modules-*.ts, packages/runtime/src/render/{Operation*,once,OpenPageProvider,BlockTree}.*, packages/blocks/src/actions, packages/builder/src/forms/OperationAction.tsx, packages/config/src/page-rest.ts, packages/server/src/operation-actions.ts and their tests
- not the reports: you are to find out for yourself

## Owns

- packages/runtime/test/modules/break.test.tsx (new) and cases in the test files of the track; every source file the track added or changed, to repair what you find; docs/DECISIONS.md

## Do not change

- packages/server/src and packages/permissions/src outside config-edit-rules.ts and operation-actions.ts; the frozen files (a repair that needs one is a finding for the report).

## What to try, each with a case that stays

1. **Lost answers:** before the work, after it, an answer that comes after *Try again* was pressed, a connection that goes while the question stands, a page closed or changed under a run, a drawer closed, the back button.
2. **Two tabs**, two people, a row changed or removed between the question and the answer, *Try again* on a `CONFLICT`. A page that draws the view an operation names in `refresh`: read again once, with a read of it on its way, a view whose catalogue is not loaded yet, one the person may no longer read.
3. **A right taken away:** the grant, the feature, `blocks.general`, the role, while the button is drawn, the form is open, the question stands, the call is under way. The configuration published anew under an open dialog.
4. **A session that ended**, or another person signed in in the same tab, at each of these places: nothing of the first person is shown to the second or sent in the second one's name.
5. **Hostile texts** in answers, names, labels, error codes and issue paths: markup, `javascript:`, 5,000 characters, writing direction marks, `__proto__`, `constructor`, no text at all, numbers and lists where a text belongs, 10,000 issues.
6. **The page's author:** 200 args, `ask` naming what is not there, an arg named like a member of an object, operands to variables that are not there, ten buttons with one operation pressed as fast as script can, `then` into a page that does the same again, and into one the person does not get (`closePages` took it away: the operation runs, nothing opens).
7. **The builder:** a page made by a later version, an operation that goes away while it is being edited.
8. **The preview:** an operation in each kind of preview (`Preview`, `ProposedPage`, `ViewPreview`, and `DocumentPreviewPanel`, new in main), by a button, by a block, through a dialog that stood open when the preview was switched, through a client kept from before; nothing may be sent.
9. **Pages that came in with the key off:** TBLK3S08 lets four ways pass on purpose: publishing a draft written while the key was on, a rollback, a template (first configuration and upgrade), a restored workspace. With `blocks.general` off, bring a page with the action in by each of them once, through the real path on the server, and give the configuration that `config.resolved` then answers to the runtime: the page opens, the button is not drawn, and a press by script starts nothing (no request but those of a page without it). Then the key on: the button is there.
10. **Small things people meet:** a phone at 360 points, the keyboard alone, `ar-XB`, a slow connection (nothing on screen for 400 ms).

Random runs where the order matters, seeded, in a few seconds. Say for each of the ten what you tried, what held and what did not, in the report under `Tried:`; `Found:` lists each fault with its case and its repair, or "nothing".

## Done when

- each case above is a test that passes; the whole folder packages/runtime/test/modules ends in under a minute
- `tblk3.sh static`, `tests` and `shell`, then `pnpm test:e2e e2e/blocks-actions.spec.ts` exit 0

NOT FROM BLOCKS: none: no screen is added.

**Existing code first** (builder rule 14): `fast-check` for random orders and texts; no search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/config packages/api-contract packages/module-registry packages/api-contract-admin packages/print packages/i18n packages/ui packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/admin apps/client apps/portal apps/workspace tools/modules packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts packages/permissions/test/matrix packages/server/test/procedures packages/server/test/permissions packages/server/test/isolation/part-60-operations.test.ts packages/server/test/module-views packages/server-admin/test/module-views`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB. 0.41 kB is left for all steps together, so code and texts of this step go into chunks that are loaded when they are used. The limit is never raised; what does not fit makes room in what the track itself added. A repair in a file of the first load (`OperationsProvider.tsx`, `modules-operations.ts`, `OpenPageProvider.tsx`, `BlockTree.tsx`, `actions.ts`) has to fit too.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** This step carries no whole run; the one of TBLK3S11 holds it. Only when it changes a package that `packages/server` or `packages/server-admin` use (`tblk3.sh reach` says so) it needs one of its own: the orchestrator then gives `tblk3.sh publish TBLK3S10` and `await` before the gate of the review.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work, and you decide on a matter of permissions: read the code against the rules below as somebody who wants to get round them, and write a failing test for each way you find before you repair it. This is the last change to the run, the question and the guard before they go to `main`, so read these files whole and not only the diff: modules-run.ts, modules-operations.ts, OperationQuestion.tsx, OperationForm.tsx, OperationSecret.tsx, OpenPageProvider.tsx, once.ts, module-call.ts, operation-actions.ts. Above all the order of the nine steps, the question on every page that is not ours, the address check of `redirect`, that a secret is kept nowhere, the once-only rule, the two stops of a preview, the key. For each repair of this step: does it hold for the neighbouring case too? Add the attack nobody thought of. Changes of an earlier try of this review may be committed already: read `git log -p <the commit under review>..HEAD -- packages apps tools e2e docs` too.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- New features; faults of `main` that the track does not touch (name them in your last message, not in a file).
