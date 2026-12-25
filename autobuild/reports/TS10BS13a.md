STATUS: DONE

A text column of a generated table now has the index `md5("f_<hex>")` (`_i<n>`) and, with `text: true`, the index on the
whole value `collate "C"` where `500 >= length("f_<hex>")` (`_i<n>u`, variant `whole`).

Verify: exit 0

## Done when

**1. The tests of the step pass with every title.**
`pnpm test packages/db/test/generated packages/records/test/move/columns.test.ts packages/server/test/isolation/record-type-moves.test.ts`

    Test Files  14 passed (14)
         Tests  247 passed (247)

`index-use.test.ts` asks as `erp_client` on a scratch database of its own (20,002 records of one tenant and 1,000 of a
second in one table, 416 characters in `extra`), no scan switched off. Tried with `left(f, 200)` put back in the renderer,
the grammar, `expectedIndexDef` and the queries: three of its six cases fail, the plan is a `Seq Scan` with
`"left"(f, 200) = ...` in `Filter`. The files were then restored.

**2. The property-based cases of `render.test.ts` are as strict as before.** Same seed, same 300 inputs, same counts. The
one difference is stricter: `und-x-icu` is no longer an allowed identifier.

**3. The three commands.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
`pnpm verify`, run once to its end after the last change to code, tests and DECISIONS:

    Test Files  2385 passed | 34 skipped (2419)
         Tests  97000 passed | 63 skipped (97063)
    verify: ok in 3251.3 s

## Changed expectations of old tests

| Test | Before | Now, and why |
| --- | --- | --- |
| `render.test.ts`, the table of 2.5 and "index: one concurrent index" | `left(f, 200)`; `collate "und-x-icu"` | the two new forms; the text of `_i1u` alone is now compared whole, not by a part |
| `render.test.ts`, "a text column is indexed by ..." | first 200 characters | renamed; both forms, in a `create` and alone, compared to the end of the statement; no other kind has a call, a length or an `_i<n>u` |
| `render.test.ts`, "the length equals the one of the shared index" | 200 = `TEXT_ENTRY_LENGTH` | gone with `TEXT_INDEX_LENGTH`, as the brief says; `WHOLE_TEXT_LENGTH` is held to 500 |
| `render.test.ts`, "index: refuses a field not indexed ..." | `variant: 'sort'` of a number | `'whole'`; `'sort'` and `''` are refused too |
| `render.test.ts`, "the check refuses any other function ..." | round `left` | turned round to both forms; `left(...)` and `und-x-icu` are now among the refused |
| `render.test.ts`, "an index of a hostile plan ..." | plans with `left` | plans with `md5`, `collate` and the limit; the second variant is asked too |
| `render-check.test.ts` | `variant: 'sort'` | `'whole'` |
| `text-index.test.ts`, definitions and lookups | `left`, and "not under row security" | the two catalog texts; `eq` and `in` through each index; the conditions under row security are in `index-use.test.ts` |
| `text-index.test.ts`, the url of 2,000 characters | control: the save fails with the `und-x-icu` index | the control is a planted index on the plain column (`54000`), because `_i<n>u` no longer fails |
| `text-index.test.ts`, built once and replay | one index per text in the replay | both; a forged column is tried in each form |
| `apply.test.ts`, "drops an index that ends invalid ..." | long text, `_i1u`, ledger number 3, ledger `create, index` | number of 8,000 digits, `_i1`, number 2, ledger `create`; every other assertion stays |
| `mirror.test.ts`, "index_failed stays ..." | long text, repaired with `'short'` | number of 8,000 digits, repaired with 7; assertions unchanged |
| `columns.test.ts` | `text: false` for `choice` and `url` | `text: true`; the case of the url became "every flagged text gets both indexes, a long text none" |

## Deviations

- `checkRenderedSql` got stricter in one more place than the brief names: a collation stands only behind the currency column
  of a money index (and in the form of `_i<n>u`). Before, `"f_<hex>" collate "C"` without the length limit passed under
  `_i<n>`, an index with which a long save fails. No template wrote it. Line in DECISIONS.
- Still accepted, as before this step: a plain `"f_<hex>"` under `_i<n>`. It is the form of every other kind, and an `index`
  statement alone does not say the kind of its column. For a text the phase answers it with `index_mismatch` (tested);
  a replay would run such a ledger row.
- `support.ts` also got `randomDigits`, used by `apply.test.ts` and `mirror.test.ts`.
- Money has no entries in `tenant.record_index_v2`: the shared index does not keep that kind. The six other fields have theirs.
- `packages/server/test/isolation/record-type-moves.test.ts` (not owned) still lists `und-x-icu` among its allowed words
  and speaks of a "sort index" in a comment. It passes; the word can go when a step owns the file.
- `replay.ts` needed no change: no text form is named there.
- No search for existing code: the step is specific to the platform (rule 14).

## Skipped

None.
