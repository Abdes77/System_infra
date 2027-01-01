# Review of TBLK2S02 · Filter, sort, cursor

One problem found and fixed.

1. **Low. A changed cursor with a list as the currency was accepted.** `isMoney` of `@erp/records` tests the currency as text, so `{ amount: 5, currency: ['SEK'] }` passed as the key of a money column and reached `after.k`. No row was shown that should not be; PostgreSQL compares it as the text `{"SEK"}`, and a maker that sorts in memory (S04) could have failed on it. `isKey` in `packages/server/src/module-views/query.ts` now asks for a text; the case is in "holds a value of the type of its column, or none" of `query.test.ts`, which failed before the fix. `isMoney` itself is unchanged, because a list of records uses it and may not change here.

## Checked, no change needed

- **Hidden, unknown and unmarked columns**: names are read from the filter as it was sent, then from the sort, before depth, shape, type and cursor. I found no filter or sort whose answer or error differs between a hidden and an unknown column. All three take the same path, one lookup, with no query. This is by reading and by the tests; time was not measured. The schema of S01 runs first and does not know which columns are hidden.
- **Yesterday's cursor of a record list is still read**: I ran `cursor.test.ts` against `cursor.ts` of `accb5ec134`. The 13 tests of today's calls pass there too and only the 5 of the new arguments fail, so the fixed values are those of the old code. The file was put back afterwards.
- A hidden default sort, both ways; the row comparison and the long form; `rowFilter` for columns named like a system value; the comparison with PostgreSQL.
- `tblk1.sh`, `tblk2.sh`, `docs/contracts/**` and `packages/*/test/contract/**` are not changed by the step or by this review. No copied files.

## For later steps

- **S03**: a key of a number column may be any finite number. An atom with `cast: 'bigint'` or `'int'` over such a column has to refuse a fraction or a too large number as `invalid_cursor` first, or a changed cursor ends in a failed statement. The same holds for `viewId` with an `idCast` other than `text`.
- **S03 to S06**: `makeCursor` takes any printable id, while `readQuery` without `id: viewId` takes only a UUID back. A view that forgets the option fails on its second page, so each maker's test has to read one.
- More than two sort columns are answered by the schema of S01 as `too_big` on the wire; `invalid_sort` for that case comes only from a direct call of `readQuery`. `packages/api-contract/test/views.test.ts` fixes `too_big`, so it was left.

## Commands, after the fix

- `pnpm test packages/server/test/module-views packages/records/test/store/cursor.test.ts`: 80 passed
- `pnpm test packages/records/test/store packages/records/test/contract packages/records/test/expr`: 24 files, 1758 passed
- `pnpm check:imports`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Not run: `pnpm verify`, as the brief says; `list-one-read.test.ts` and `index-plan.test.ts`, because nothing in `packages/records` was changed.
