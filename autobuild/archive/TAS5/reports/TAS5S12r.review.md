No changes needed.

Nothing under `packages/`, `docs/` or `tools/` was changed by this review, so no full `pnpm verify` was run again and there is no `Verify:` line
of mine; the builder's (`exit 0 in 2857 s`) stands for the same code. The step changed no frozen contract file and copied no file.

## Read

- **The cut** (`share/cut.ts`): `trimScreen` with the sender's access of this moment, no `dropText`, `typeIds` of the cut screen. A stored value that
  is no screen gives `{ screen: null, removed: 1, typeIds: [] }`. An error of the record store comes out as an error, not as "nothing left".
  The right to export stays with `mayExportTypes` and `makeScreenCopy`.
- **The job**: defined in one place, `registerServerJobs()`, which `apps/worker` and the cron route call. `accessFor` gets no `fromRequest`.
  `share-worker.ts` defines the job itself, with the lease of the test.
- **K1**: both shares are seeded as rows without an event; the entry sends B's ids and C's tenant id too and throws when A's link, copy or document is
  missing. `prepare` only sets the rights number of A's own copy; it hides nothing of B or C.
- **Tests**: `wired.test.ts` goes through `testApp()` and the queue. Each listed "Done when" case is there. The search for a kept PDF has a counter-check
  (the title is found), and `FILES_DIR` is set, so the comparison of the files is a real one. The import search of case 13 also sees
  re-exports, `import *` and dynamic imports.
- **Changed outside "Owns"**: `packages/server/test/share/send-support.ts`, test support only; `setStage` does what it did. Reasonable, and reported.
- No `assistant/rules/` and no `tools/checks/assistant-actions.mjs`: right that no row was added.

## Tried by hand and put back

- `cutForSender` answers the stored screen uncut: exactly the case of the deleted and the no longer readable record fails (1 failed, 23 passed).
- `cutForSender` with `dropText`: 10 cases fail.
- Not repeated: the builder's trial without `attributesHash`.

## Run

- `pnpm test packages/server/test/share/wired.test.ts`: 24 passed.
- `pnpm test packages/server/test/share packages/server/test/jobs packages/server/test/isolation/jobs.test.ts`: 18 files, 423 passed.
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`: 2 passed, `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3985 cases, 0 failed; ... tenant jobs covered 71 of 71)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `git grep -n "cut:" packages/server/src`: one place hands a cut over, `packages/server/src/jobs/index.ts:117`.
