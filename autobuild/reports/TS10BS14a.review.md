No changes needed.

Changed frozen contract file, reviewed: `docs/contracts/records.md` (§1.1 last sentence, §1.10 new, §5 `type`). The text is
that of `docs/design/part-33.md` section 6 with the number 1.10 for 1.8. No frozen test file changed, nor
`packages/records/test/contract`, `packages/permissions/test/contract` or `autobuild/steps/ts10b-tests.mjs`. This review
changed no file but this one, so `pnpm verify` was not repeated; the builder's report has `Verify: exit 0`.

## What was checked

1. **From the type to the table.** Every use of `tableOf`, `fieldSql`, `rowColumns`, `rowValues`, `columnOfField`,
   `elementSets`, `isLongText`, `jsonRecordTable` and `.storage` in `packages/records/src`, read by hand. Each works on the
   placed type or has a sound reason not to (the table in the builder's report is right). `packages/server/src` uses none;
   `tools/records/backfill-links.ts` builds its text in the transaction that runs it.
2. **Text built outside its transaction.** `compileBranch` and `fillNumbers` are repaired. `list`, `totals`, `labels`, `get`,
   `getMany`, `history`, `allows`, the dry-run rights, audit details, `holdsOn`, the index fill, stored totals, unique keys and
   links all build their text inside. What stays outside never runs: the refusal passes, the parameter count of a rule, the
   key of the totals memory. The fingerprint of a cursor holds no SQL, so a cursor from before a move goes on after it.
3. **Permission conditions.** A condition over a column that is not `live` reads `extra`. A branch names the target's table
   when it is built; a target without a valid table gives text that cannot run, so it fails closed. A moved placement without
   a table throws and never falls back to the shared rows.
4. **What is kept between calls.** `placedType` keeps its answer by the placement object, which belongs to one tenant, type
   and revision, and then by the type object, so neither another tenant nor a reader with other hidden fields gets it.
5. **`packages/records/src/move/sql.ts`** (outside "Owns"): the change is needed. With `tableOf` for the source, `copyBack`
   would have written the target over itself.
6. **The three older test files and the fixture**: only the forced `indexed` flags are taken off; no assertion changed.
7. **Do the new tests fail when the code is wrong?** Eight single changes, each run against `placed.test.ts` and put back:

   | Changed | Result |
   |---|---|
   | `compileBranch` takes the column outside its function again | 2 cases fail |
   | `create` asks the configured storage | 5 fail |
   | `columnOfField` without the overlay | 2 fail |
   | `rowColumns` without the overlay | 16 fail |
   | a column that is not `live` is used | 1 fails |
   | `reverting` is not placed | 2 fail |
   | the source of a move is the moved table | 1 fails |
   | `isLongText` without the overlay | none fails |

   The last one changes nothing today: all its callers already pass the placed type. The overlay there protects a later caller.

8. **Commands, all exit 0**: `pnpm test packages/records/test/move` (69 tests); `pnpm test:contract` and
   `pnpm test:contract:indexed`, both over `packages/records packages/permissions/test/contract` (4,876 passed, 4 skipped
   each); `pnpm test:legacy` (8,789 passed, 4 skipped); `node tools/verify.mjs --only typecheck`, `lint`, `check`.
   The four cases of `test/rollup/isolation.test.ts` that failed once for the builder passed in these runs; the cause of
   that failure is still not known.

No file was copied, so `THIRD_PARTY.md` needs no row.

## Known and left, not faults of this step

- `castFields` in `move/sql.ts` (behind `copyAfter`, `copyIds` and `findUnfit`) reads the source through `fieldSql`, which
  names the moved columns once the type is `moved` or `reverting`. Those three functions then fail with a database error;
  they write nothing wrong. By the briefs they run only before the switch (TS10BS20, TS10BS21). A later step that copies
  forward again after `moved` must change this first.
- Until TS10BS15 the job that counts records reads the shared table only, so the guard on slow queries sees an old count, or
  none, for a moved type.
- The second write of a `filling` field (TS10BS23) and the refusal in `switching` and `reverting` (TS10BS16) are in §1.10
  but not built yet. Nothing in the product makes a placement before TS10BS26.
