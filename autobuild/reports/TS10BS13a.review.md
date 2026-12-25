No changes needed.

The step changed no frozen contract file, no migration and not `autobuild/steps/ts10b-tests.mjs`. This review changed no file
but this one, so the builder's `pnpm verify` was not repeated.

## What was checked

1. **The grammar, as an attacker.** The old and the new `checkRenderedSql` were run side by side on 600,000 mutated texts
   (tokens deleted, replaced, inserted, swapped, repeated; seeds: every statement both renderers write). 5,794 texts pass now
   that did not before. In every one the only new thing is `md5("f_<hex>")` as the third of four parts under `_i<n>`, or the
   exact form of `_i<n>u` with the same column twice: with those turned back to the plain column, the old check accepts the
   rest. None was left over. 12,884 texts pass both. The samples of texts that pass no longer, `left` and `und-x-icu`
   set aside, are a collation on another column than a currency (the deviation the builder reports; stricter, and
   no template writes it).
2. **The index condition, with an own table.** 60,000 rows owned by `erp_migrator`, forced row security, asked as
   `erp_client`: `md5(f) = md5(...)` is in `Index Cond`; `eq` and `in` on the whole value are an `Index Only Scan` with 0 heap
   fetches; without `500 >= length(f)` in the query, and with `left(f, 200)`, a `Seq Scan`. Another tenant finds nothing.
3. **`index-use.test.ts` fails with `left(...)` put back** (renderer, grammar, `expectedIndexDef`, queries): 3 of 6 cases
   fail, as the builder's report says. The files were restored; `packages` and `docs` equal the commit. Unchanged, the file
   passed three times in a row (its data is random), some 10 s each.
4. **Changed expectations of old tests**, one by one against the table in the report: each follows from the brief. `apply.test.ts`
   and `mirror.test.ts` keep every other assertion. In the property case of `render.test.ts` the allowed identifiers got fewer.
5. **`expectedIndexDef`, `indexVariants`, replay, `columnsOf`**: the catalog text is that of the brief; an older form ends as
   `index_mismatch` or `sql_refused` and nothing is dropped; `columnsOf` gives `text: true` for the four text types and `choice`.
6. **The statement in DECISIONS**: no `insert into ... record_type_placements` in `packages/*/src`, `apps`, `tools` or the
   migrations.
7. **Commands**: the tests of the step (14 files, 247 tests) pass; `node tools/verify.mjs --only typecheck`, `--only lint` and
   `--only check` exit 0. No copied file, so no row in `THIRD_PARTY.md`. No scratch database and no process left.

## Known and left, not faults of this step

- A plain `"f_<hex>"` under `_i<n>` still passes the grammar, also for a text (an `index` statement does not name the kind of
  its column). It passed before this step. The phase answers it with `index_mismatch`; a replay would build it from a ledger
  row changed by hand, and a very long text would then fail to save there.
- `packages/server/test/isolation/record-type-moves.test.ts` still has `und-x-icu` among its allowed words and "sort index" in
  a comment. The step does not own the file; `checkRenderedSql` refuses that collation, so nothing gets through.
