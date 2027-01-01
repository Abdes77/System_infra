# TBLK3S05 · What comes back

## Outcome

After a run the person gets what the operation answers: nothing but the words, a secret shown once, an address to go on to, a file, or a row that `then` can use.

## Read

- autobuild/SPEC.md Q60.44; docs/design/part-60.md section 4.1 (`result`), 4.4 (`then`), section 5 (the row on `result: 'redirect'`)
- packages/runtime/src/data/modules-run.ts, render/{OperationsProvider,OperationQuestion}.tsx, actions.ts; packages/module-registry/src/{operation,catalogue}.ts; tools/modules/catalogue.ts
- packages/runtime/src/print/printPage.ts lines 249 to 259 (`downloadBlob`) and print/index.ts; packages/blocks/src/blocks/list/CsvTools.tsx lines 16 to 26 (`download`, a second copy of it); the outputs of `apiKeys.create`, `webhooks.create` and `connections` (`url`) in packages/api-contract/src/contract/{api-keys,webhooks,connections}.ts

## Owns

- packages/runtime/src/render/OperationSecret.tsx (new), the part of modules-run.ts and actions.ts after the call; packages/runtime/test/modules/results.test.tsx (new)
- the optional member `resultAt` of an operation: packages/module-registry/src/{operation,catalogue}.ts, tools/modules/catalogue.ts, with cases
- the one download: `downloadBlob` moved to packages/ui (its own file and entry), given on by packages/runtime/src/print/{printPage,index}.ts under the same name, and used by packages/blocks/src/blocks/list/CsvTools.tsx in place of its copy, with a test in packages/ui
- packages/i18n/locales/{en,ar-XB}.json, `modules.secret.*`; docs/DECISIONS.md

## Interfaces

`resultAt?: string` (the form of an arg's name) says which member of the procedure's answer holds the result, because the procedures of today name it differently (`key`, `secret`, `url`). Default: `secret`, `url`, `file`, and for `row` the whole answer. Only together with a `result` that has one; else `defineOperation` refuses.

- `none` or absent: only the words.
- `secret`: a dialog with the value, *Copy* and the sentence that it is shown once. It closes only by its button or `Escape`, not by a click outside. The value lives in the state of that dialog and nowhere else: not in `OperationOutcome`, a query cache, the address, a toast, a console line, an error's text or a page variable, and it is gone when the dialog closes or another person signs in. A clipboard that refuses is said; the value can still be selected.
- `redirect`: judged on the text as it came, before anything is parsed: no control character, space or backslash anywhere, and it begins, letter for letter, with `https://<one of redirectHosts>` followed by `/`, `?`, `#` or its end. So another case, a port, a user name and a line break are refused by the text itself. Then `new URL` has to agree: `https:`, that host, no user name, password or port. Else the general refusal, without the address in it. It goes to `url.href` with `window.location.assign`, one place that a test can replace. No `then`, no toast after it.
- `file`: an answer `{ name, content, type? }` with text or bytes becomes a download with `downloadBlob`. A name is stripped of path and control characters.
- `row`: `{ id, version?, … }` becomes a `ModuleRow` (the other members are its `values`), given in the outcome and to `then` as the event's values, `id` and `version` among them. An answer without a text `id` gives no row, and `then` runs with nothing.
- `then` runs after a success only, once, and never after `redirect`.

An answer of another shape than declared never throws: the run is done, the words say so, and the console names the operation, never the answer.

## Done when

- `pnpm test packages/runtime/test/modules/results.test.tsx`: each result, with and without `resultAt`; addresses that are not followed: `javascript:`, `data:`, `http:`, `//host`, a relative one, another host, a host that only ends or begins like the allowed one, upper case and an international name, a port, a user name in front, a line break or a tab inside; the secret is found nowhere after closing: search the document, both storages, the query cache, the arguments of every console method and of the toast; `then` in its four kinds with values of the row; answers of a wrong shape
- **the third attack of design section 5**: a button labelled "Open" on a stand-in operation that makes a key (`result: 'secret'`, its args fixed by `value`): the question comes first and says so, and without a yes nothing is called and no secret is shown
- `pnpm test packages/blocks/test/list packages/runtime/test/print` passes unchanged; `createObjectURL` for a download stands in one place in `packages/**`; the one in apps/client/src/views/backup-codes.tsx (the backup codes of the second factor) stays as it is: it is sign-in code and not this track's
- `tblk3.sh static`, `tests` and `shell` exit 0

NOT FROM BLOCKS: none: the dialog is one for every operation, no page and no block. Say so in the report.

**Existing code first** (builder rule 14): an address is judged with the browser's own `URL`, never with a pattern of ours; downloading is `downloadBlob` of packages/runtime/src/print/printPage.ts, copying exists (grep `navigator.clipboard`): move and use them, write no second one. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/runtime packages/i18n packages/blocks packages/blocks-staff packages/builder packages/site packages/ui apps/admin apps/client apps/portal apps/workspace packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts packages/module-registry packages/config packages/api-contract packages/api-contract-admin tools/modules packages/server/test/module-views packages/server-admin/test/module-views`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load. actions.ts is in it: what shows a secret, judges an address or makes a file is not.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB. 0.41 kB is left for all steps together, so code and texts of this step go into chunks that are loaded when they are used. The limit is never raised; what does not fit makes room in what the track itself added.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** This step carries no whole run; the one of TBLK3S08 holds it.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work. Read `redirect` and `secret` as an attacker who controls the answer or the page. Does anything remember the secret (a closure in a kept list, the state of the run, React Query, the back button, a test id)? Can `then` receive more than the row?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- Which operations have which result (none of TBLK3S09 has one; later tracks); `form` with an operation (TBLK6).
