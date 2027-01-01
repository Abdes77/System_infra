STATUS: DONE

# TBLK3S02a · Which operations there are, and where nothing runs

Rule 14: platform code, no search; the lazy store is `useSyncExternalStore`. No dependency from outside; `@erp/runtime` now names the workspace package `@erp/module-registry`.
NOT FROM BLOCKS: none: no screen.

## What is there

- `packages/runtime/src/data/modules-operations.ts`: the store of a catalogue (one per loader, loaded with the first question), who may use an operation, and `modules` with what is absent answering `unavailable`.
- `packages/runtime/src/render/OperationsProvider.tsx`: gives `modules` where the client has a `call` of its own. The run comes in as `runFor(page)`; until TBLK3S02b it answers `unavailable`. `OpenPageProvider` binds it to its page through `useBlocksOfPage`.
- `packages/runtime/src/render/page-of.ts`: `pageOf` reads `ours` and `blocks.general`, nowhere else. `packages/runtime/src/render/once.ts`: the guard; it gives `null` for a start it ignores. `runWorkflow` stands on it.
- `RuntimeShared.preview`, from the prop `preview` of `AppRuntime`, set by `Preview` and `ViewPreview`. The prop's type is `true`, so nobody can hand over `false`.
- `apps/client/src/module-call.ts`: `withCall` and `moduleCall` take `{ look, preview }`, both required.

## Done when

1. **operations.test.tsx**: 35 tests passed. Unknown, retired, view, feature off, each form of grant, the names of `Object.prototype`, the same object until the rights change, a late and a failed load, `ours` and the key at the page (a block of it, the page beside it, its drawer, outside any page), and the guard.
   Tried by breaking the code, each time red: `ours` taken for any value (4 failed), the page not given its own `modules` (6 failed), `api.call` asked instead of `Object.hasOwn` (1 failed).
2. **The flag through the real components**: `packages/builder/test/preview/runtime-knows.test.tsx` (new), 3 tests passed: `Preview` read only, with "Live actions" and under "View as", `ProposedPage`, `ViewPreview`. Without the prop in `Preview` 2 fail, without the one in `ViewPreview` 1.
3. **module-call.test.ts, previews**: in read only, "Live actions", "View as" and both together every operation is refused with `NOT_FOUND` and no request, and a view is sent with its headers. Without the stop 4 fail.
4. **module-call.test.ts, the catalogue answers late**: a view and an operation through the real `api`, a view through a preview client, each with the four changes: no request, `NOT_FOUND`, and a call made after the change is sent, once. Nothing changed: sent once. Without the second look 14 cases fail; with the first look taken only after the wait 14 fail as well. 52 tests passed in the file.
5. **cost.test.tsx**: no line of before changed, one case added (the runtime's own `modules`: same requests, no catalogue). `actions.test.tsx` and `start-error-key.test.ts` are unchanged.
   `pnpm test packages/runtime/test/modules packages/runtime/test/render/actions.test.tsx packages/runtime/test/render/start-error-key.test.ts packages/builder/test/preview apps/client/test/module-call.test.ts`: `Test Files 8 passed (8)`, `Tests 122 passed (122)`.
6. **The commands**, one after the other on the final code:
   - `tblk3.sh static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`.
   - `tblk3.sh shell`: `shell 343.3 kB, at most 344.25 (main 342.25 + 2, never over 350)`.
   - `tblk3.sh tests` with the paths of the brief: `Test Files 639 passed (639)`, `Tests 15623 passed (15623)`, `RUN-END exit 0 in 557 s`.
   - `pnpm test:e2e e2e/blocks-actions.spec.ts e2e/builder-preview.spec.ts`: `6 passed (45.5s)`, `RUN-END exit 0 in 66 s`.

Not run, as the brief says: `pnpm verify`.

## A test that was changed

"a preview sends its headers with it" in `module-call.test.ts` sent `members.remove`, an operation, through three preview clients. It was written before the rule that a preview sends none. It now shows a view sent with the same headers and every operation refused, in four kinds. "takes a catalogue handed in" passes the new required argument and asks the same as before.

## For the reviewer and TBLK3S02b

- The second look is the last statement before `send`. Inside the client of oRPC a few promise steps (encoding the request) still follow before `fetch`; no network answer or timer is waited for there.
- When the catalogue cannot be loaded, `call` rejects with the error of the load, as before, and not with `NOT_FOUND`. Nothing is sent, and the next call loads again.
- The real catalogue is empty today, so every test hands in entries; no operation of the product has been looked up yet.
- The first load grew by about 1 kB over main; 0.95 kB of the allowance is left for the steps after this one.

Deviations:
- A preview client refuses a procedure also when a view names it too, or when its operation is retired.
- `operation(name)` is also `null` for an entry without `feature` and for one with a staff `permission`, of which `me.get` says nothing. TBLK11 needs its own answer for the staff app; the loader is a prop of `OperationsProvider`, not yet of `AppRuntime`.
- Outside an open page the key counts as missing too, not only `ours`.
- `preview` of `withCall` is required beside the look; the brief asks that of the look only.
All four but the place of the loader are in `docs/DECISIONS.md`.

Skipped: none
