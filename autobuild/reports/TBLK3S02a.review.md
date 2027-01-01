No changes needed.

# TBLK3S02a · review

Reviewed: `git diff 710894b84f48e068c292338241a6e6b6eebe3c23 1d7696a9109119b9f00906d09eba6f8ce612c433`, with the code around it. No file of the step was changed by this review, so the working tree is the builder's commit.

Frozen contract files changed by the step: none (nothing under `packages/*/test/contract/**` or `docs/contracts/**`).
Paths the builder was not allowed to change: `autobuild/steps/tblk3.sh` and `autobuild/steps/tblk3-main-shell` are as they were.
Rule 7: no file was copied from elsewhere; the one new dependency is the workspace package `@erp/module-registry`.

## What was tried, as somebody who wants to get round the rules

**The two stops of a preview.**
- Every mount of `AppRuntime` outside tests was listed: the shell (the ordinary client, no preview), the portal twice (a client without `call`, so no `modules`), `Preview` and `ViewPreview`. Both previews set the prop without a condition; `ProposedPage` draws through `Preview`. `AnswerScreen` hands its `RuntimeShared` on by spreading, so the flag stays.
- Every client that has a `call` was listed: `api` and the clients of `previewApiFor`, both made by `withCall`, nothing else. The map of preview clients only ever holds clients made with `preview: true`.
- `call` past the proxy: the client inside answers `call` as a procedure of that name, which no catalogue names; `withoutUnpublished` and `proposedApi` read through the proxy and reach the same preview `call`; `readingApi` of the view preview builds an object without `call`, so nothing is given there.
- A procedure that a view and an operation both name, and one whose operation is retired, are refused in a preview (decision recorded). Names are compared exactly after the catalogue named them, so another case, a space, an array or a path below a known one sends nothing.
- A preview drawn inside the shell's runtime: the inner `OperationsProvider` always sets its own block runtime and its own run context, so nothing of the outer runtime reaches the blocks of the preview.

**Whose call it is.**
- The first look is the first statement of the call, the second the last statement before `send`, with no `await` between; one function for every client.
- Taken away, each in turn, on a copy that was put back: without the second look 14 cases fail, with the first look after the wait 14 fail.
- Probes of my own, run and removed (they passed, so they found nothing to repair): the page runtime's own query client learns of the other person before the shell's does (the call is dropped, through `onOtherUser`); a sign-out that got no answer followed by another person signing in (dropped, the client changes owner).
- The catalogue there already: covered by a case. Its first load failed: the call rejects with the error of the load and sends nothing; the next call looks anew.

**Who is told that an operation is there.**
- A right is read in `mayUse` only, from the catalogue entry and `me.get` (`features`, `grants`); the rule is the server's (`ProcedureMeta.grant`: a list means any, an empty list nobody). Names go through a `Map` and grants through `Object.hasOwn`, so the names of `Object.prototype` give nothing.
- What a block gets of an entry is the part `OperationInfo` names; the procedure, the feature, the grant and how it is called stay in the store.
- `modules` is given only when `Object.hasOwn(api, 'call')`; an `AnswerScreen` gets none, also inside a page that has it.

**Whose page it is.**
- `ours` and the key are read in `pageOf` only, from the `RuntimeCtx` and the block runtime of the open page. `RuntimeCtx` is provided by `AppRuntime` (from named members, nothing spread from the configuration) and by `AnswerScreen` (no `modules`). The features of the block runtime are those of `me.get`. The configuration, a page, a block's settings, the address and the arguments of `run` were tried in the builder's case and cannot say it.

**The guard and `runWorkflow`.** Same behaviour as the `starting` reference it replaces: one per open page, taken from the press, freed after an exception; `actions.test.tsx` and `start-error-key.test.ts` are untouched and pass.

**Tests.** Each "Done when" item has its cases and they assert what they claim (checked by the two mutations above and by reading; the builder's other mutations are in its report). The case of `module-call.test.ts` that was rewritten is the one the brief names.

## Commands, on this code

- `pnpm test packages/runtime/test/modules apps/client/test/module-call.test.ts packages/builder/test/preview/runtime-knows.test.tsx`: 4 files, 96 tests passed.
- `bash autobuild/steps/tblk3.sh static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`.
- `bash autobuild/steps/tblk3.sh shell`: `shell 343.31 kB, at most 344.25 (main 342.25 + 2, never over 350)`.
- `bash autobuild/steps/tblk3.sh run tests '... tests <the paths of the brief>'`: the run on exactly this code, `Test Files 639 passed (639)`, `Tests 15623 passed (15623)`, `RUN-END exit 0 in 557 s`; `tblk3.sh ran tests` exits 0.
- `pnpm test:e2e e2e/blocks-actions.spec.ts e2e/builder-preview.spec.ts`: `6 passed (31.5s)`.
- Not run, as the brief says: `pnpm verify`.

## For the steps that build on this (nothing to repair here)

- TBLK4: a `RuntimeShared` of its own for a standard page has to carry `preview` on (spread the one above), or the first stop is lost inside a standard page of a preview; the second stop holds either way. A drawer host inside that tree makes whatever page the address names `ours`, so that host may open the standard page's own pages only.
- TBLK11: the loader handed to `OperationsProvider` has to be one function for the life of the app. The store is kept per loader, so a function made anew at each draw would load again at each draw and never answer.
- TBLK3S02b: after the second look a few promise steps of the oRPC client still stand before `fetch` (the builder says so too); no answer of the network and no timer is waited for there.
