# Review of TUI06S15d

One problem found, in a test; no product code was changed.

## Found and changed

1. **Medium, a test that failed at random and proved nothing when it passed early.** `apps/client/test/oauth-accounts.test.tsx`, "does not send the browser of the next person to a sign-in they did not begin". The fake answered `oauth.start` after a timer of 0 ms and nothing held it, so the answer could come before `me` named the second person; the browser was then sent to the vendor for the first person, which is right.
   - The cause is the test, not `oauth-accounts.tsx`: the guard reads whose cache it is when the answer comes, and with the answer held it is right every time.
   - Now the answer is held until the user has changed, and the test first checks that the call went out. No wait for a time, no retry, the same assertions.
   - As the builder left it: 8 of 20 runs of the file failed. Repaired: 0 of 20. Repaired, with the guard taken out: 15 of 15 failed, only this test.

The other new tests were read for the same pattern. Each holds its answer by a promise, uses fake timers, or has nothing under way, so none was changed.

| File | Failed, idle machine | Failed, six busy processes on four cores |
|---|---|---|
| `apps/client/test/oauth-accounts.test.tsx` (repaired; after the 20 above) | 0 of 15 | 0 of 7 |
| `apps/client/test/currencies.test.tsx` | 0 of 15 | 0 of 7 |
| `apps/client/test/data-in-other-user.test.ts` | 0 of 15 | not run |
| `packages/runtime/test/data/owner-data-in.test.tsx` | 0 of 15 | 0 of 7 |
| `packages/runtime/test/data/use-import-jobs.test.tsx` | 0 of 15 | 0 of 7 |
| `packages/runtime/test/data/import-jobs.test.tsx` | 0 of 15 | not run |
| `packages/builder/test/datasource-editor/editor.test.tsx` | 0 of 15 | not run |
| `packages/builder/test/datasource-editor/try.test.tsx` | 0 of 15 | 0 of 7 |

## Faults put in, and taken out again

The first nine rows are three runs each, with the same red tests each time; the last four are one run each.

| Fault | Red |
|---|---|
| `cache.mine()` out of `start` | 4 tests |
| `start` asks a fresh `ownCache(client)` | the same 4 |
| a fresh `ownCache(client)` handed to `createImportJobs` | 1: "first used by what is left of the user before" |
| `current` through `client` | 2 |
| `entryOf` through `client` | 2 |
| `importCsv` without `sendOnce` | 1 |
| the re-read after `importCsv` with a fresh `ownCache` | 1 |
| no guard before `currencies.set` | 1 |
| the late list written through `queryClient` | 1 |
| no guard in `rereadType` (the merge's join) | 1 |
| `importCsv` through `withRetry`, so that it repeats | 2 |
| main's emptying off | 13 |
| "Try it" goes on after its builder is gone | 27 |

(The `oauth-accounts.tsx` guard is above, 15 runs.) `git diff` names no product file afterwards.

## The merge `88e5643c4`, `packages/runtime`

Right. The three conflicts (`RuntimeDataProvider.tsx`, `cache.ts`, `import-jobs.ts`) keep both sides: main's `rereadType` with its `cache.mine()` moved to `cache.ts` unchanged and is the only one; the `csv` memo depends on both `cache` and `jobs`; nothing else of main's rule differs from `fccd63fb6`. What it left open, an `ownCache` made in the module that comes late, is what this step closed.

## Judged right

- The clean-up effect of `useImportJobs` may go: `followOwner` runs before anything is mounted, and the provider draws everything under it anew by `tenure`.
- `UsedCurrencies` keeps counts and the last list in refs. They do not reach the next person: the shell keys the runtime by tenant and user, so the page is mounted anew.
- The points under "Open" in the builder's report are main's files and are stated as read, not reproduced. I agree with leaving them.

No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## Ran

- The plan's test list, after the repair: exit 0, 140 files, 2,494 tests.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`, and `node tools/checks/frozen.mjs --reviewed`: exit 0.
- The loops and faults above.
- Not run: the full `pnpm verify`, as the brief says (TUI06S16 runs it on this code); the browser suites; `pnpm kpi:k6`, because no shipped code changed since the builder's 321.2 kB.

## Read

- The whole diff; `cache.ts`, `use-import-jobs.ts`, `import-jobs.ts`, and the import and provider parts of `RuntimeDataProvider.tsx`; the re-merge diff and the diff of `src/data` against main.
- For point 3: `api.ts`, `page-data.ts`, the user's part of `shell.tsx`, `UsedCurrencies.tsx`, `TryPanel.tsx` to its calls, and the places that send or read again in `HandRates.tsx`, `ScheduleDrawer.tsx`, `EntityDrawer.tsx`, `PackDialog.tsx`, `imports.tsx`, `legal-entities.tsx`, `connections.tsx`, `oauth-accounts.tsx`. Not the rest of those files.
