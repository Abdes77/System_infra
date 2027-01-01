# TBLK3S02b · The run

## Outcome

A press on a button bound to `runOperation` calls the module's procedure once, says how it ended, reads again what changed and goes on with `then`. Blocks get the same through `useOperation`. What has to be asked first is refused until TBLK3S03 and S04 can ask it, so nothing runs unasked at any point of the track.

## Read

- autobuild/SPEC.md Q60.41; docs/design/part-60.md section 4.3 (the paragraph "`run` does, in this order"), 4.1 (the bullet "An operation asks before it acts")
- from TBLK3S02a: packages/runtime/src/data/modules-operations.ts, render/{OperationsProvider.tsx,once.ts,OpenPageProvider.tsx}
- packages/runtime/src/actions.ts, render/reach.ts; packages/module-registry/src/operation.ts
- packages/runtime/src/data/errors.ts, own.ts, cache.ts lines 760 to 815 (`ownCache`) and 540 to 575 (`rereadType`); packages/runtime/src/share/form.ts lines 88 to 126 (`outcomeOf`: when nobody can say whether it was done); packages/runtime/src/offline/connection.ts and how `RuntimeDataProvider.tsx` learns the state of the connection
- packages/ui/src/problem.ts; the interceptors of apps/client/src/api.ts

## Owns

- packages/runtime/src/data/modules-run.ts (new), packages/runtime/test/modules/run.test.ts (new) with a helper beside it, preview.test.tsx in packages/builder/test/preview (new)
- packages/runtime/src/actions.ts, render/{OpenPageProvider.tsx,reach.ts,OperationsProvider.tsx}; the comment on `errors` in packages/module-registry/src/operation.ts
- packages/i18n/locales/{en,ar-XB}.json: `modules.run.*` (`ar-XB` by `pnpm i18n:test-language`), and in packages/i18n/test/i18n.test.ts the list of all namespaces with the case of one that is loaded later (`knowledge` is the example); docs/DECISIONS.md

## Do not change

- packages/runtime/src/data/RuntimeDataProvider.tsx, data/keys.ts and any file named packages/runtime/src/data/modules.ts.

## Interfaces

**The run** (`modules-run.ts`, a chunk of its own, loaded with the first run; its texts are the namespace `modules`, loaded by the same chunk and not added to `NAMESPACES`). At the press, before anything else: `ownCache(client)` is taken and carried through form, question, call, *Try again*, rereading and `then`; args, row and version are copied, and what is shown, asked and sent is that copy. **While the tab knows no signed-in person yet, a press starts nothing** (without a word; cache.ts itself is not changed). When somebody else has signed in, or the session has ended, at any later point, the run ends: nothing is sent, shown or read in the other person's name. Then exactly this order, each refusal ending it before anything is called:
1. a run of the same button is under way: `cancelled`, without a message (the guard of S02a; the key is the operation's name, its args and the row)
2. a preview: "This is a preview", with "Live actions" too. On a page that is not ours, `blocks.general` missing among the page's features: "not available". That is the browser's rule and no wall: the server checks only the procedure's own feature and grant (design 2 D3, D12), so never write that it refuses a run for this key
3. no connection: "This needs a connection". An operation is never kept for later
4. **a name in `args` or `ask`, or in the args of `modules.run`, that is no own key of the declared `args`: "not available"**, with a warning that names it. Only declared args ever reach `toInput`; `version` and `commandId` come from the run alone. Then args that are asked (`ask`), or required and not bound: the form (TBLK3S03)
5. the question (TBLK3S04): `confirm`, or on a page that is not ours every operation that is not `quiet`
6. the call: `toInput` of the entry's declaration when the entry says so (the package `@erp/module-registry` is then loaded), else the args with `version` and `commandId` where declared; through `api.call` with `askFor` of the cache taken at the press; `api.call` itself drops what waited for the catalogue while the person changed (TBLK3S02a), and such an end is one without a word
7. read again: `records:<type key>` with `rereadType`; a view through an optional function of the `modules` that is there (TBLK2 gives it; without it nothing). After `CONFLICT` too, and it says that the row had changed
8. the words: `doneKey`, or the refusal (below). What the app already says itself (`QUOTA_EXCEEDED`, `TENANT_READ_ONLY`, `SERVICE_UNAVAILABLE`, `UNAUTHENTICATED`) is not said twice
9. `then`, whose operands read **the answer's row and nothing else**: page variables, `user` and `value` as always, but a `field` never the event that was pressed

The parts that ask and show come in as functions. Where one is missing (the form, the question, any `result` but `none`, until S03, S04 and S05) the run ends with `unavailable` and says "not available".

**`errors`** has one form everywhere, the one `problemOf` of `@erp/ui/problem` reads: `CODE`, `CODE:<issue code>`, `CODE:<reason>`. Correct the comment in `operation.ts`. The raw error is kept until the text is chosen (`toDataError` drops what `problemOf` needs); without a line the general words of `modules:run.errors`.

**Once only.** `commandId` is made with `newId()` once per press. **Nobody knows the outcome** when no answer came, when the status is 500 or above, for the codes `INTERNAL_SERVER_ERROR`, `BAD_GATEWAY`, `SERVICE_UNAVAILABLE` and `GATEWAY_TIMEOUT`, and for an error with neither a code nor a status (a proxy's page of HTML): `endedWithoutAnswer` alone is not enough, `outcomeOf` says why. Then *Try again* sends the same input with the same `commandId` and the same version. It is offered only for an operation with `commandId` or `row.version`; for any other the text says that nobody knows whether it was done and that the person should look first, and the data is read again. It is never said to be refused.

**The version.** `opts.version`, else that of `opts.row`, else the member `version` of the event, the last two only when their `id` is the value of `idArg`: a row of another id gives none. An operation that needs a version and has none does not run.

**`openablePages`** follows the page inside `then`.

## Done when

- `pnpm test packages/runtime/test/modules/run.test.ts` proves the order of the nine, one refusal for each, and **KB5**: 500 random runs for each of an operation with `commandId`, with a version, with both, over a server in memory that keeps both rules: double press, an outcome nobody knows (no answer, 502, 504, HTML, `INTERNAL_SERVER_ERROR`; before the work and after it), two tabs, *Try again*, in random order. One press never has two effects; two tabs with one version have one. For an operation with neither, 500 runs show at most one call per press. The report has the line `KB5:` with the counts. Seeded, the seed printed on failure (`fast-check` may be a development dependency). The file ends in under 30 s
- in the same file: an undeclared arg through a page and through `modules.run`, `version` and `commandId` among the names; a version from a row of another id; another person signed in while the question stands, during the call and before `then`; a press while no person is known: 0 calls, also when the person becomes known right after; `errors` in its three forms; `then` with a `field` after a `none` result is null
- `ours` and the key at the page, for a button and for a block's `modules.run`: a `quiet` operation and one that is not, with a `RuntimeShared` that has `ours` and without, with the key and without
- packages/builder/test/preview/preview.test.tsx, through the **real `Preview`**: read only, "View as", "Live actions", and `ProposedPage`; a `quiet` operation, so that nothing else stops it, once by a button and once by `modules.run`: `api.call` is called 0 times
- `tblk3.sh static`, `tests` and `shell`, then `pnpm test:e2e e2e/blocks-actions.spec.ts e2e/modal.spec.ts` exit 0; the chunk of the run is in no file of the first load, and cost.test.tsx passes unchanged

NOT FROM BLOCKS: none: no screen, only the messages of `toast`.

**Existing code first** (builder rule 14): `problemOf`, `askFor`, `ownCache`, `rereadType` and `newId` exist, and `outcomeOf` of packages/runtime/src/share/form.ts shows when an outcome is unknown; for the random runs `fast-check` is installed. The run itself is platform code: no search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/runtime packages/i18n packages/blocks packages/blocks-staff packages/builder packages/site packages/ui apps/admin apps/client apps/workspace packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** This step carries no whole run; the one of TBLK3S03 holds it.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work, and you decide on a matter of permissions: read the code against the rules below as somebody who wants to get round them, and write a failing test for each way you find before you repair it. Look for a way to a call that skips one of steps 1 to 5: an exception in between, a second press while a chunk loads, a page redrawn under a run, another person signing in in the same tab, a grant taken away while a dialog stands open, a value changed after the press (an object handed over by reference), a name that is a member of `Object.prototype`, an arg the operation does not declare, `modules.run` called by a block. Is the effect counted by what the server in memory did and not by the calls made? Does the random test fail when you break the guard, the reuse of `commandId`, the version or the rule for an outcome nobody knows (try each)? Do the preview cases fail when you take away either stop?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- The form (S03), the question (S04), what comes back beyond `none` (S05), `can` and buttons (S06); views (TBLK2) and settings (TBLK4). Never copy from their branches.
