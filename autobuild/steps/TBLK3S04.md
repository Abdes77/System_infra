# TBLK3S04 · Asking first

## Outcome

Before an operation runs, the person reads in the operation's own words what will happen and to whom. A page can give a button any label; it can neither change, shorten nor skip that question. This is the wall behind which a page's author cannot let somebody else act for him unknowingly.

## Read

- autobuild/SPEC.md Q60.43; docs/design/part-60-review.md, M2; docs/design/part-60.md section 4.1 (`confirm`, `quiet`, "An operation asks before it acts"), 4.3, and in section 5 the two rows on a button labelled "Open" and on `runOperation` bound through `value`
- packages/runtime/src/data/{modules-run,modules-operations}.ts, render/{OperationsProvider,OperationForm}.tsx and their tests
- packages/runtime/src/data/modules.ts and data/modules/access.ts: what `view`, `useRows` and `useOne` answer before the catalogue and the code of the views are there (`view` null, the hooks `pending`), and for whom
- packages/module-registry/src/{check,operation,catalogue}.ts and modules/{people,members}.ts; tools/modules/catalogue.ts (`fieldsOf`); packages/blocks/src/modules.ts (`ModuleFieldInfo`, `useModuleRow`)
- packages/api-contract/src/contract/{people,members}.ts (`list` of each); `roles` of `ResolvedConfig` in packages/config/src/contract.ts; `FieldValue` in packages/blocks/src/fields

## Owns

- packages/runtime/src/render/OperationQuestion.tsx (new) and the place where it is given; packages/runtime/test/modules/confirm.test.tsx (new)
- the optional member `names` of an arg: packages/module-registry/src/{check,catalogue}.ts, tools/modules/catalogue.ts, `ModuleFieldInfo` in packages/blocks/src/modules.ts, with a case in each package's test. `checkFields` of check.ts serves the params of views too: `names` is a member of an arg only, and a param that has it is refused
- the optional member `view` of `OperationRunOptions` in packages/blocks/src/modules.ts (below), handed on by `runOfBlocks` and `PressOptions` of OperationsProvider.tsx and by `Press` and `RunParts.question` of modules-run.ts
- packages/i18n/locales/{en,ar-XB}.json, `modules.question.*`; docs/DECISIONS.md

## Interfaces

**When.** An operation with `confirm`: always. On a page that is not ours (S02a) every operation that is not `quiet`. A `quiet` one never. `modules.run` of a block is judged by the page the block stands in (`pageOf` of TBLK3S02a), so the blocks of our own pages do not ask twice; outside a page nothing is ours. The question comes after the form and is the last thing before the call; what is confirmed is exactly what is sent, the copy made at the press with what was typed since.

**What it says.** Title and text of `confirm`, both with the value `name`; without `confirm` the operation's label as title and "This will be done for {{name}}" as text. `tone: 'danger'` gives the button its colour. The button carries the operation's label, never the button's label of the page. Below stand, as rows of label and value in the declaration's order, **all args that are sent**, whoever set or typed them, so that a role or an address hidden in a page is read before it is given; one with `helpKey` shows it, only an arg without a value is left out. Each value is text in a `bdi`, cut at 200 characters with an ellipsis, so that a long one pushes nothing out of sight.

**Who or what (`name`)** is found from the value that will be sent as `idArg` (of an operation without `row`: no `name`, the rows below say it all), in this order:
1. the title column of `opts.row` when that row's `id` is this value: `view(name).title` names the column. A row does not say which view it came from, so a block that hands over a row names it in the new optional `view?: string` of `OperationRunOptions` (TBLK3 may add members there). Without it, for a view this person may not use, while `view` still answers null, or when the title is hidden or empty: the next way. No block names one before TBLK5; it is tested with a stand-in. A row of another id is never used
2. what the arg `names`: the new optional member `names: 'person' | 'role' | 'invitation'` of an arg in `defineOperation` (additive; the catalogue carries it):
   - `person`: read by the question itself with `people.list({ ids })`, a query of its own that is gone with the question. (`useNames` of the blocks cannot serve: it does not tell loading, failed and "no member" apart. `usePeopleNamesState`, new in main, does, but it remembers a name for minutes, and the question says what is true now.) A name is chosen by the person who bears it and is not unique, so beside it stands what they cannot choose: the e-mail address from `members.list` when this person may read it, else the id. A blank name counts as none: then the address or the id alone
   - `invitation`: its e-mail address from `members.list`, else the id
   - `role`: the name in the roles of the resolved configuration, else the id
   While one is loading the button waits; failed or not found: the id stands there with "this name could not be read", and the button works. `members.list` is asked only while such a question stands, through the app's client when it has it (a local type with the optional member; RuntimeDataProvider.tsx is not touched).
   Views of main may serve instead, through `useModuleRows`, where they say the same: `people.all` (param `ids`) for a name, `members.invitations` for the address of an invitation, `members.all` for that of a member. Then all of this holds: a row counts only when its `id` is the value that is sent (the ids are user ids and invitation ids); `pending` is loading, `unavailable` is a person who may not read it; "not found" is said only of a list read to its end and not `truncated` (`members.all` and `members.invitations` come in pages, at most 500 rows, and filter by no id); an answer older than the question is read again before the button works
3. else the label of the arg with the value itself
Never from the event, a page variable or any other text of the page: those are the author's words. A value that takes several is named one by one.

**`typed`**: the person types `name`, or, when there is none or only an id, the operation's label; spaces at the ends do not count, everything else does. Until then the button does not work and says why.

**`preview`**: the row of that view of kind `one`, asked through `useModuleRow` with the args, as rows of label and value (`FieldValue`). While it is `pending` the button waits: that is also the first answer of every view, until its catalogue and code are loaded, and no "cannot be shown" flashes up meanwhile. On an error it says so with *Try again* (`refetch`) and the button waits; `unavailable` (a person who may not read the view, or a runtime that has none): one line says that a preview cannot be shown, and the question can be answered. Its columns with their labels and types come from `view(name)`, in the order of the declaration; a column in `hidden` is left out. No operation of this track has one; it is tested with a stand-in (packages/runtime/test/modules/stand-in.ts makes a view of kind `one`).

**The focus** starts at *Cancel* for `danger`, else at the button; `Enter` never reaches the button of a danger operation first. `Escape`, the cross and a click outside are a no: `cancelled`, nothing is called, and the form, when there was one, is there again with its values.

It is no page and no block: one question for every operation, drawn from its declaration (`NOT FROM BLOCKS: none`, with this reason, in the report).

## Done when

`pnpm test packages/runtime/test/modules/confirm.test.tsx` passes, with a runtime that counts calls, and holds:
- **the case of the spec**: a page whose button is labelled "Open" runs an operation shaped like `members.remove` with the id fixed by `value`: the question names the member and the removal, "Open" stands nowhere in it, and nothing is called before the answer
- the same with a role set by the page (the question says which role to whom), with an event that carries another row's name, with a row of another id, with an id nobody has, with two members of one name, a member without a name, a name still loading and one that failed, a person who may not read `members.list`, with a name that holds markup, another writing direction and 5,000 characters
- ours and not ours, with and without `confirm`, `quiet`; `typed` in its three forms; `preview` in its four states (`pending`, also before the code of the views is there; a row; an error; `unavailable`); a name by way 1 with the view named, not named and not for this person; the focus; every way to say no; form, question, no, form again
- an operation somebody may not run never comes to a question
- every arg that is sent has its row, also a typed one, a starting value left as it was, and one of 5,000 characters followed by another
- packages/blocks/test/modules.test.tsx, packages/module-registry/test and the tests of the views (packages/runtime/test/modules/{views,rows,chunk}.test.tsx) pass; only cases are added
- `tblk3.sh whole TBLK3S03`, `static`, `tests` and `shell` exit 0; `node tools/checks/module-catalogue.mjs` passes

**Existing code first** (builder rule 14): `Dialog`, `FieldValue`, the people lookup and the browser's `bdi` do it; no search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/runtime packages/i18n packages/blocks packages/blocks-staff packages/builder packages/site packages/ui apps/admin apps/client apps/portal apps/workspace packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts packages/module-registry packages/config packages/api-contract packages/api-contract-admin tools/modules packages/server/test/module-views packages/server-admin/test/module-views`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB. 0.41 kB is left for all steps together, so code and texts of this step go into chunks that are loaded when they are used. The limit is never raised; what does not fit makes room in what the track itself added.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** This step carries no whole run; the one of TBLK3S06b holds it, with the tests of packages/server and packages/server-admin, which use the registry since TBLK2. The gate of its review asks for the green end of the run of TBLK3S03; the orchestrator gives `tblk3.sh await TBLK3S03` before that gate.
A line the gate looks for in the report starts at the first column, without markup.

If the whole run of TBLK3S03 is red, its failures come to the reviewer of this step, who repairs their cause; a new run then follows on this step's code.

## For the reviewer

You did not see the work, and you decide on a matter of permissions: read the code against the rules below as somebody who wants to get round them, and write a failing test for each way you find before you repair it. Take the part of a page's author with every right to edit pages and none over members. With labels, args, `ask`, `then`, page variables, the address, an event of a list, two buttons, a drawer over a window and texts in every language, try to make an administrator confirm something other than what the question says, or not notice what it says. Is there any path from a press to `api.call` without the question on a page that is not ours? Is what is shown the same object that is sent? Can a wrong `ours` or `quiet` come from data? Can somebody else than the person named be meant (a name taken over from a colleague, an id read as a name)? Changes of an earlier try of this review may be committed already: read `git log -p <the commit under review>..HEAD -- packages apps tools e2e docs` too.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- Which operations declare `confirm` (TBLK3S09); what comes back (S05); setting `ours` (TBLK4); a picker for ids (TBLK5).
