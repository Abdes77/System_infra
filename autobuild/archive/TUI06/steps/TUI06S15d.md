Rule 16 as it stands in autobuild/RULES.md holds: this step makes no new screen; the one text it adds stays in the dialog as it is drawn.

# TUI06S15d · The next user in the same browser: imports and the other calls of the track

## Outcome

Main (`fccd63fb6`, merged in `88e5643c4`) empties a query client in the tick in which its `me` names another user (`followOwner`, `onOwner`, `ownCache`, `leaveTo` in `packages/runtime/src/data/cache.ts`; its tests: `packages/runtime/test/data/owner.test.tsx`). The track session joined the running imports with it in the smallest way (`ownCache(client)` made inside `createImportJobs`). This step makes the join right and proves it.

1. **Imports** (`use-import-jobs.ts`, `import-jobs.ts`, `RuntimeDataProvider.tsx`). The `OwnCache` is the one the provider made for this user, handed down; one made inside the module that is loaded later could already be the next user's. After somebody else signed in, in this tab or another:
   - `start` sends nothing in the next user's name and says so (`IMPORT_NOT_STARTED`), also when the module came late, and also when it was here already; a start whose answer comes late keeps nothing;
   - `cancel`, `dismiss` and `current` find nothing of the user before; reading stops; an import that ends late refreshes nothing for the next user;
   - the clean-up effect of `useImportJobs` stays only if `followOwner` leaves something for it to do: read, decide, say which.
2. **The direct import and the check of a file** (`records.importCsv`): the same, by main's own way for writes (`maySend: cache.mine`, if it fits a file that is already chosen): a file chosen by one user is not sent in the name of the next.
3. **The rest of the track**: read every place where the track writes or reads a query client or sends a change (company, currencies and rates, amounts and `money.context`, data sources and "Try it", imports page, connected accounts): each uses the shell's or the runtime's client that main empties, and none keeps an answer, a draft with values, or a file of the user before in a module variable or another client. Repair what does; list what you read. The finding of S07's review ("record entries of the person before can stay in an open tab") is main's now: say whether it is closed for this track's entries, by a test.
4. **A text for `IMPORT_NOT_STARTED`** (S15c's review): the import dialog says that the import was not started and to try again, not "The file could not be processed.". One key in `en.json`, then `pnpm i18n:test-language`.

## Read

- `packages/runtime/src/data/cache.ts` from "whose cache it is" on; `packages/runtime/test/data/owner.test.tsx`; the merge `git show 88e5643c4 --remerge-diff -- packages/runtime`; `autobuild/reports/TUI06S15c.md` and its review

## Owns

- `packages/runtime/src/data/use-import-jobs.ts`, `import-jobs.ts`, the import part of `RuntimeDataProvider.tsx`, their tests; `packages/blocks/src/blocks/list/import-model.ts`, `ImportDialog.tsx` and their test; the catalogs; repairs of point 3 in the track's own files

## Do not change

- Main's rule itself (`followOwner`, `ownCache`, `leaveTo`, `onOwner`, `onOtherUser`) and its tests. No server file, contract, permission rule, feature key, migration, frozen test or check. The plan's `protect` list restores such files and fails the attempt.

## Done when

- A test for each line of points 1 and 2 that changes the user of the client as `owner.test.tsx` does, and is red without the join (say which line you took out to see it).
- `Joins:`, `Repairs:` and `Open:` are in the report, each at the start of a line; `docs/DECISIONS.md` has your `- TUI06S15d:` lines.
- The plan's checks exit 0. No full `pnpm verify` in this step: TUI06S16 runs it next, on this code. Say so in the report.

## Working notes

- `import-jobs.ts` stays out of the first load. The shell was 320.17 kB before this merge; main now records 320.77, and at most 1 kB over that is allowed: run `pnpm kpi:k6 --gate` once and write the number.
- Every promise in test code is awaited or returned. No raised limit, skip, retry or loosened test. `pg_ctlcluster 16 main start` when a test needs the database.
- No git writes. Under `autobuild/` you write only `autobuild/reports/TUI06S15d.md` (first line `STATUS: DONE`) and `kpi.json` through its command.
- **Reviewer**: this is a question of one user's data and name in front of another. RUN the step's tests and TRY TO BREAK them: take `cache.mine()` out of `start`, and hand down a fresh `ownCache`: a test must fail each time; take your faults out again (`git diff` proves it). Judge the merge `88e5643c4` itself for the files of `packages/runtime`, which nobody else reviews. End with "Ran" and "Read". No full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).

## Out of scope

- The full verify and the browser suites (TUI06S16), documents (TUI06S17).
