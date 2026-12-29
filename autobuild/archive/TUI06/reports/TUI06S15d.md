STATUS: DONE

Joins:
- **Imports.** The provider's `OwnCache` goes through `useImportJobs` to `createImportJobs`; none is made in the module that loads later. One place decides whether a file may go out: `start` in `use-import-jobs.ts`, after the wait for the module (`!cache.mine()`, `IMPORT_NOT_STARTED`). `current`, `cancel`, `dismiss`, the reader and the late answer of a start read the client through that `OwnCache`.
- **Clean-up effect of `useImportJobs`: removed.** `followOwner` leaves it nothing to do. The provider calls it on every client it is given, and it empties everything but `me` in the tick in which another user or tenant is named, before the next user is drawn. The existing tests on "another user", "another tenant" and "no CSV at all" pass without the effect.
- **Direct import and check of a file.** `records.importCsv` goes through main's `sendOnce` with `maySend: cache.mine`: refused as `UNAUTHENTICATED` like every other write, and never repeated.
- **S07's finding** (entries of the person before in an open tab): closed for this track's entries, by `packages/runtime/test/data/owner-data-in.test.tsx` (records, converted totals, money context and rates, data source rows, imports) and `apps/client/test/data-in-other-user.test.ts` (15 keys of the settings pages).

Repairs:
- `UsedCurrencies.tsx`: a change read the list first and then sent the new one, so it could go out in the next user's name; its late answer was written into the next user's cache. Both stopped with main's `ownCache`.
- `oauth-accounts.tsx`: a late answer to "Connect" sent the next user's browser to the vendor's sign-in. Stopped the same way.
- The dialog says "The import was not started. Try again." (`list.csv.refusal.notStarted`).

Open:
- **Before `me` is read again nothing in this page can know of the next user** (main reads it on focus, and every 30 or 300 s). Until then a file still goes out under the new session. This is main's rule for every write; a signal between tabs is noted in `docs/DECISIONS.md` (K4R8) as TUI01's.
- **The builder's draft store** (`packages/builder/src/store.ts`, main's): changes that wait behind a save under way are still sent after the builder is gone, so also after somebody else signed in. The data source editor saves through it. Not repaired: it needs a way to tell the builder whose session it is, in three files of main. Read, not reproduced.
- **`apps/client/src/views/builder.tsx`** (main's): a draft the route is still loading when the user changes can be handed to the next mount, with the grants of the user before. Read, not reproduced.
- `csv.exportCsv` (main's) has no such check: an export asked for in the same moment would be made with the next user's rights. Read, not reproduced.
- Of TUI06S15c, unchanged: the menu entries, and the smaller points listed there.

## Done when

**A test for each line of points 1 and 2, red without the join.** Each line was taken out alone, the tests run, and the line put back (the diff before and after was identical).

| Line taken out | Tests that went red |
|---|---|
| `!cache.mine()` in `start` | module here, module late, another client of the page learned it first (4 tests) |
| that check on a fresh `ownCache(client)` | the same 4 |
| a fresh `ownCache(client)` handed to `createImportJobs` | "first used by what is left of the user before" |
| `entryOf` or `current` through `client` instead of `cache` | cancel, dismiss and current find nothing |
| `if (waiting())` before a late start is kept | "answered late keeps nothing" and 6 older ones |
| the reader hearing that its entry is gone | "reading stops in the tick" and 3 older ones |
| the guard on a late read | "ends late refreshes nothing" and 7 older ones |
| `sendOnce` around `importCsv` | "a direct import and a check ... are not sent" |
| `cache` of the re-read after `importCsv` | "a direct import ... that ends late refreshes nothing" |
| the guard, or the own cache, in `UsedCurrencies.tsx`; the guard in `oauth-accounts.tsx` | one test each |
| the line of `IMPORT_NOT_STARTED` in `import-model.ts` | 2 dialog tests |
| main's emptying, in the runtime and in `api.ts` | 10 and 3, both new files among them |

- The first three faults were run five more times, with the same result each time. Before that, two of my tests were too weak: one stayed green without the check, one was red only in some runs. Both were rewritten.
- Not shown red alone: the `cache` given to `rereadType` in `import-jobs.ts`. The guard on a late read stops that path first.

**The plan's checks:**
- `pnpm test` on the plan's list: 140 files, 2,494 tests passed. After it only `use-import-jobs.test.tsx` changed; with the two other import test files it then passed five times (61 tests).
- `pnpm kpi:k6 --gate`: exit 0, navigation p95 74.7 ms, **shell 321.21 kB** (main 320.77, at most 321.77).
- `node tools/checks/frozen.mjs --reviewed`, `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0.
- **No full `pnpm verify` was run**, as the brief says; TUI06S16 runs it on this code. No browser suite either, beyond the one of K6.
- `docs/DECISIONS.md` has four lines `- TUI06S15d:`.

## What was read for point 3

None of these keeps an answer, a draft with values or a file in a module variable or in a client main does not empty.

- **Company** (`legal-entities*`), **imports page** (`imports*`): the app's `queryClient`; each change is one call. After a conflict they only read again.
- **Currencies and rates** (`currencies*`): the same client. "Add rate" reads the stored rate before it writes; main's emptying ends that read, so nothing is sent (test in `currencies.test.tsx`).
- **Connected accounts** (`oauth-accounts.tsx`, the track's part of `connections.tsx`): the same client.
- **Amounts and `money.context`**, converted totals, data source table: the runtime's client only.
- **Data sources and "Try it"**: `sessions` in `DataSourceEditor.tsx` is a module variable with typed drafts, but it hangs on the source object of one open builder, and a builder opened anew starts empty (new test). "Try it" calls nothing once its builder is gone (new test).
- Searched, not read whole: the other changed files of `packages/blocks` and `packages/builder`, for module variables, storage, clients and calls.

Deviations:
- `sendOnce` in `packages/runtime/src/data/timeline.ts` is now exported, to use main's function instead of a second one.
- Two tests were added in `packages/builder/test/datasource-editor`; no builder code changed.
- The new row of `docs/KPI_LOG.md` names `S081`; the KPI command wrote it so.

Skipped: nothing that needs an account or a key.

Existing code (rule 14): no search; all of it is specific to the platform and uses main's `ownCache` and `sendOnce`.
