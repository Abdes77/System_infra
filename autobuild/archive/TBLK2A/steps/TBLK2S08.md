# TBLK2S08 · One reading hook, and reading ahead

## Outcome

A block is written once for records and for a module's data: one hook, one shape, columns with the same types. A page that shows a view has its first rows when it opens, as one with records does.

## Read

- autobuild/SPEC.md Q60.28, Q60.29, "Frozen clauses changed"; docs/design/part-60.md sections 4.3, 6, 4.8 (`list`, `summary`, `figure`: who will use the hook)
- packages/blocks/src/{contract,modules,hooks}.ts; src/blocks/list/query.ts (`knownSort`), test/contract/{define.test.ts,helpers.tsx}
- packages/runtime/src/nav/prefetch.ts, src/print/{printPage,tree}.ts, src/data/{modules,queries,ahead}.ts; every place that reads a `DataNeed`: `grep -rn DataNeed packages apps`
- docs/HOWTO.md "How to change a frozen contract"

## Owns

- packages/blocks/src/rows.ts (new), src/contract.ts, src/index.ts, src/modules.ts (one optional member); packages/blocks/test/rows.test.tsx (new); the frozen packages/blocks/test/contract/define.test.ts (cases added only), tools/contract-frozen.json, one record line in docs/DECISIONS.md
- packages/runtime/src/nav/prefetch.ts, src/print/{printPage,tree}.ts, src/data/modules.ts (its query options, shared with the hook); packages/runtime/test/nav/ahead-modules.test.tsx (new), a case in test/print

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.

### Added after TBLK2S07

- A hook that asks nothing (`enabled: false`) uses `MODULE_NOT_ASKED_KEY`, never the key of the view it names: TanStack Query keeps one set of options per key. The same holds for the branch of `useRows` that is not in use, and for reading ahead.
- After a refusal the rows go at once (`followRefusals`, as for records); after lost and wrong answers and `QUOTA_EXCEEDED` they stay.
- `packages/runtime/test/modules/stand-in.ts` has `viewServer`, `viewEntry`, `viewRow`, `refusal`. Measure `Shell:` against 342.58 kB of the merged main; the track is at 343.7, so at most 344.58.

## Do not change

- what a block of today reads or declares; any case of define.test.ts that is there; docs/contracts/**; every other file of packages/*/test/contract/; TBLK1* files, tblk1.sh, tblk2.sh

## Interfaces

```ts
type RowsSource = { typeId: string } | { view: string; params?: ModuleValues };
useRows(source: RowsSource | null, q?: { filter?, sort?, pageSize? }): RowsState
RowsState { status: LoadStatus | 'unavailable', columns: RowsColumn[], rows: SourceRow[], hidden, error, hasMore, truncated?, loadMore(), refetch() }
RowsColumn { name, type: FieldTypeKey, label: { text } | { key }, sort, filter, options? }
SourceRow { id, version?, values, can? }
```

- `name` is the field id for records and the column's name for a view. A record's fields come from the user's record types, a view's columns from `ViewInfo`; hidden ones are in neither. Both branches keep the number of React hooks the same when `source` changes from one to the other.
- `truncated` needs a member in `ModuleRowsState`: add it as optional ("may add members, change none"). `useRecords` and `useModuleRows` stay as they are.
- A sort or a filter by a column the source does not have, or this person does not see, is left out for records as `knownSort` does today, and for a view before the call, so that a block with an old setting draws rows instead of an error.
- `DataNeed` gets `{ source: 'module', kind: 'list' | 'one', view, params?, filter?, sort?, limit? }`. When a page is about to open it is read under the hook's key, once, after the catalogue is loaded; a view this person may not use asks nothing; a failure is silent; a stale answer is refreshed as for records. `wide` prefetches as for records.
- Print: a page with a module need prints that block as empty of rows, as a list that cannot be loaded; other needs are untouched. Every `switch` or cast on `kind` must know the new source: TypeScript finds only some.

Then `pnpm contract:record`; fill its line for `packages/blocks/test/contract/define.test.ts` with the clause "`DataNeed` with `source: 'module'` (design part 60, section 6)", the reason and `review: autobuild/reports/TBLK2S08.review.md`, and append it at the end of docs/DECISIONS.md.

## Done when

- rows.test.tsx: the same component over records and over a view (stand-in of S07) draws the same table; the source changes while it is drawn; without `modules`; an unknown sort
- ahead-modules.test.tsx: hover and click make one request, the click finds the answer; a page without a module need asks what it asked before
- define.test.ts: added cases for the new need (list and one), those of today unchanged; `node tools/checks/frozen.mjs` passes
- `pnpm test packages/blocks` and the runtime's print and nav tests pass; `Shell:` in the report as in S07

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/blocks/test/rows.test.tsx packages/blocks/test/contract packages/blocks/test/modules.test.tsx packages/runtime/test/modules packages/runtime/test/nav packages/runtime/test/print`
- `pnpm test packages/blocks`
- `pnpm test packages/runtime apps/client`
- `pnpm bundle:report` alone

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** The one whole run of this group of steps comes after this step's gate, on GitHub or in a worktree here, and the step does not end before it is green. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. You are also **the independent reviewer of the frozen contract**: your report lists `packages/blocks/test/contract/define.test.ts` by this full path and says that only cases were added and why the clause is additive. If you change that file, run `pnpm contract:record` again and correct the hash in the record line. Search every reader of `DataNeed` yourself.
**You never run the full verify and never wait for one.** Is there a log `.tmp/tblk2/verify-TBLK2S08.log` that has ended (`grep -aE '^VERIFY-END| FAIL '` in it) and is red, repair the cause, also when it lies in an earlier step of the group, prove it with the test that failed and say so. Is there none, the run comes on the code as you leave it.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- A block that uses the hook (TBLK5, TBLK6); totals of a view.
