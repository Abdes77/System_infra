# TBLK3S02a · Which operations there are, and where nothing runs

## Outcome

A block can ask by name which operation this person may use. Two stops stand before anything can run: the runtime knows that it is a preview, and the client of a preview sends no operation whatever the runtime says. A call belongs to the person who made it: it is dropped when somebody else is signed in by the time it could be sent. One guard keeps a button from starting twice. No operation runs yet.

## Read

- autobuild/SPEC.md Q60.41 (last sentence); docs/design/part-60.md section 4.3 (`operation`, `run` step 2), 2 D5, D11
- packages/blocks/src/modules.ts lines 150 to 210 and 270 to 380; packages/module-registry/src/catalogue.ts
- packages/runtime/src/AppRuntime.tsx lines 155 to 225; packages/runtime/src/render/{context,OpenPageProvider,AnswerScreen}.tsx
- apps/client/src/module-call.ts; apps/client/src/api.ts lines 175 to 310 and 465 to 486; packages/runtime/src/data/cache.ts lines 690 to 815 (`followOwner`, `endOwnWork`, `ownCache`); apps/client/test/module-call.test.ts
- packages/builder/src/preview/Preview.tsx lines 200 to 230, assist/ProposedPage.tsx lines 145 to 165, views-editor/ViewPreview.tsx lines 45 to 70
- packages/runtime/test/modules/cost.test.tsx; packages/runtime/test/render/{helpers.tsx,actions.test.tsx,start-error-key.test.ts}

## Owns

- new: packages/runtime/src/data/modules-operations.ts, packages/runtime/src/render/{OperationsProvider.tsx,once.ts,page-of.ts}, packages/runtime/test/modules/operations.test.tsx
- packages/runtime/src/render/context.tsx (one member), AppRuntime.tsx (a prop and the provider), render/OpenPageProvider.tsx (`runWorkflow` on the guard; the page's own `modules`), packages/runtime/package.json; packages/runtime/test/modules/cost.test.tsx (cases added only)
- packages/builder/src/preview/Preview.tsx and views-editor/ViewPreview.tsx (one prop each), with their tests
- apps/client/src/module-call.ts, apps/client/src/api.ts (the calls of `withCall`), apps/client/test/module-call.test.ts; docs/DECISIONS.md; pnpm-lock.yaml

## Do not change

- packages/runtime/src/data/RuntimeDataProvider.tsx, data/keys.ts and any file named packages/runtime/src/data/modules.ts: TBLK2 and TBLK4 build there at the same time.

## Interfaces

**Which operations there are** (`modules-operations.ts`). `operation(name)` gives the `OperationInfo` of a catalogue entry, or `null`: unknown, retired, a view, its feature not among the person's, or its grant not held (a list means any of them, an empty list nobody; `me.get` gives both). The catalogue (`@erp/module-registry/catalogue.json`) is loaded by a dynamic import on the first question about a name and never before; until it is there the answer is `null`, then the provider gives a new object once. A failed load is tried again at the next question. The loader can be handed in (tests; the staff app in TBLK11).

**Where it is given** (`OperationsProvider.tsx`). Inside `RuntimeDataProvider`, around the children, the drawer and the window of `AppRuntime`: it reads the block runtime, adds `modules` and gives it on. Only when `Object.hasOwn(api, 'call')`. Members another track fills are taken from the `modules` that is there already; what is absent answers `unavailable` as the hooks of `@erp/blocks` do (`view` and `settings` give `null`). `run` answers `unavailable` until TBLK3S02b.

**Whose page it is.** `OpenPageProvider` gives its own tree a `modules` whose `run` is bound to that page, when the block runtime above it has one (an `AnswerScreen` has none and gets none). `ours` is `RuntimeShared.ours === true` in the `RuntimeCtx` **of that open page**, never at `AppRuntime`: TBLK4's `StandardPage` hands its tree a `RuntimeShared` of its own with `ours: true`, for its page and its own drawers, and a company's version none. The key is read the same way: `blocks.general` among the `features` of the block runtime of that open page (TBLK4 adds the key for the tree of a shipped page). Both in one function `pageOf(rt, blocks)`, in packages/runtime/src/render/page-of.ts and nowhere else, that also compiles without the member `ours`; do not declare that member. Outside an open page nothing is ours. Neither is an option a block, a page or the configuration can set.

**The preview, two stops.**
1. `RuntimeShared.preview?: true`, from a prop `preview` of `AppRuntime` that `Preview` (also under "View as", "Live actions" and `ProposedPage`) and `ViewPreview` always set. TBLK3S02b stops there with words.
2. `previewApiFor` gives a `call` that rejects, with `NOT_FOUND` and without a request, every procedure that an entry of kind `operation` names, for each kind of preview. So a caller that forgets the prop sends nothing either. The cases of module-call.test.ts that send `members.remove` through a preview client were written before this rule: they now show a view sent with its headers and the operation refused; say it in the report.

**Whose call it is** (`module-call.ts`; board order 1299). `moduleCall` waits for the catalogue before it sends, and this track is the first to use it. So it asks whose call it is before it waits for anything, and once more in the same tick in which it sends, with no `await` between that second look and the send. When somebody else is signed in by then, or a session ended in this tab meanwhile, the call is dropped: no request, and the promise rejects with `NOT_FOUND`, like every call that is not sent. The look is `ownCache(queryClient).mine()` of `@erp/runtime`, which holds both the person and the count of sessions that ended in this tab; add no second counter. It is handed to `withCall` and `moduleCall` by api.ts for the ordinary client and for every preview client (as a function: `queryClient` is made further down in that file), and it is no optional argument: a caller that forgets it does not compile. TBLK3S02b looks for itself at each point of the run; this is the look nobody can leave out.

**The guard** (`once.ts`): one helper that ignores a start while one of the same key is under way, from the press to the end, also after an exception. `runWorkflow` moves onto it with one key per open page: its behaviour stays exactly.

## Done when

- operations.test.tsx: unknown, retired, view, feature off, each form of grant; the names of `Object.prototype`; the same object for the same name until the rights change; a failed load and the next question; `ours` and the key read at the page: with a `RuntimeShared` that has `ours` around one page, for `modules` in a block of it, of a page beside it, of its drawer, and outside any page
- the flag reaches `RuntimeShared` through the real `Preview` (read only, "View as", "Live actions"), `ProposedPage` and `ViewPreview`
- module-call.test.ts: in each kind of preview client every operation is refused without a request, a view is sent; the ordinary client as before
- module-call.test.ts, **the catalogue answers late** (held back by the test), through the real `api` (a view and an operation) and a preview client (a view): meanwhile `me` names another person, the person signs out (`signOut` with its answer), the session is refused (`unauthenticated`), somebody signs out and the same person signs in again: no request for the procedure in any of them, also once the catalogue is there, and the promise rejects; nothing changed meanwhile: sent once. A call made after the change is sent for the new person. The cases fail when the second look is taken away
- the cases of cost.test.tsx pass unchanged, and a page of today loads no catalogue; actions.test.tsx and start-error-key.test.ts pass unchanged
- `tblk3.sh static`, `tests` and `shell`, then `pnpm test:e2e e2e/blocks-actions.spec.ts e2e/builder-preview.spec.ts` exit 0

NOT FROM BLOCKS: none: no screen.

**Existing code first** (builder rule 14): platform code; the lazy store is `useSyncExternalStore`. No search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/runtime packages/i18n packages/blocks packages/blocks-staff packages/builder packages/site packages/ui apps/admin apps/client apps/workspace packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load. Only what `operation(name)`, the provider and the guard need stands in it.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** This step carries no whole run; the one of TBLK3S03 holds it.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work, and you decide on a matter of permissions: read the code against the rules below as somebody who wants to get round them, and write a failing test for each way you find before you repair it. You decide about the two stops of a preview and about who is told that an operation is there. Find a way in which the runtime of a preview does not know that it is one, or in which a preview client sends an operation: another mount of `AppRuntime`, a client kept from before, a procedure that a view and an operation both name, `call` reached past the proxy. Whose call it is: is the first look taken before anything is awaited and the second in the tick of the send, for every client that has a `call`, also when the catalogue is there already and when its first load failed? Can a call of one person leave under the session of another? Can a page, a block, the configuration or the address make a page `ours` or bring the key? Is a right read anywhere else than in the catalogue entry and `me.get`?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- The run (TBLK3S02b); the form (S03), the question (S04); views (TBLK2), settings and `ours` itself (TBLK4). Never copy from their branches.
