STATUS: DONE

# TS9MS08 · The generated comparison of the reduction with `evaluate` (KM1) and the importable generator

Files:
- `packages/records/test/rollup/gen.ts` (new): `Rng` (mulberry32), `genTypes()` (both sample types and
  `allFieldsType()`, a `json` type with one field of every `FieldTypeKey`, `orgUnit`,
  `multiReference` and `attachment` included), `fieldsOf`, `genRecord`, `genScope`, `genExpr`
  (every node kind of records.md §4.1; each node from design 2.4 with chance 2/3; operands field,
  literal or variable; depth up to 4; returns the kinds outside 2.4 it drew), `genCase(seed)`.
  The value pools hold dates with years below 100 and `9999-12-31`, date-times at and off whole
  hours, money in four currencies; records have missing values and, rarely, raw values of
  another class; scopes have `user.id`, `now`, `today`, `page.*`, `vars.*` with fitting,
  unfitting, null and missing values.
- `packages/records/test/rollup/generated.test.ts` (new): 8,000 seeds in ten `it` chunks; each
  reduction is computed once per case and reused across its 16 records; a final `it` asserts the
  totals and prints the two KM1 lines.
- `docs/DECISIONS.md`: two lines at the end (how cells, outcomes and boundary hits are counted;
  what values records hold).

## Done when

1. `pg_ctlcluster 16 main start` ran first: "Cluster is already running."
2. `pnpm verify` exits 0. Ran it in full: `Test Files 890 passed | 17 skipped (907)`,
   `Tests 32636 passed | 30 skipped (32666)`, `exit 0`.
3. `pnpm test packages/records/test/rollup` passes: `Test Files 2 passed (2)`, `Tests 222 passed (222)`.
4. The plan's KM1 check (the JSON-report command from `plan.json`):
   ```
   KM1: 55024 pairs, 0 differences
   KM1 coverage: 65 cells, min 46 true and 262 false per cell, 1822 boundary hits
   generated.test.ts 1992 ms, 11 cases, max 361 ms
   ```
   The floors are 20,000 pairs, 0 differences, 50 or more cells, 20 true and 20 false per cell,
   500 boundary hits, 10 s in all, and no case over 2,000 ms. The test also asserts these things:
   - The fixed list of 65 cells is built from `FIELD_TYPES` ops with money left out. It covers
     `eq` with the field on the left and on the right, `or` union, nested `and` and empty
     intersection on 7 classes each, `in` on 6 classes, and each of `lt`/`lte`/`gt`/`gte`,
     unflipped and flipped, on number, date and dateTime.
   - No reducible expression produced a cell outside that list.
   - Each of the 14 kinds outside 2.4 was drawn more than 0 times, and every expression holding
     one gave null. The kinds are `not`, `ne`, `contains`, `startsWith`, `empty`, `hasAny`,
     `hasAll`, field against field, value against value, money, `or` over two fields, `or` with a
     range child, `or` of none, and `or` with a child of no constraint. Each kind was drawn 108 to
     157 times per 4,800 seeds, measured while tuning.
   - The reduction is neither always nor never refused.

   The frozen-file check `git diff --quiet HEAD -- packages/records/test/contract docs/contracts
   tools/contract-frozen.json` passes. `packages/records/src/rollup` and `constraints.test.ts` are
   unchanged too.

Proof that the test can fail: I temporarily changed `constraints.ts` so that `lte` gave an
exclusive bound, then restored it byte for byte (`git diff` empty). The run then gave
`KM1: 55024 pairs, 263 differences`, 11 failed cases, and the smallest failing pair was printed
(seed 449, `gte` value-first on a date field).

Lint: `biome check packages/records/test/rollup/` is clean. The package `tsc` covers only `src`,
so I typechecked both new files with a temporary tsconfig: no errors. The temporary file was
removed.

Rule 14: this step is platform-specific test code (the reduction of our expression contract), so
no search was run. The mulberry32 `Rng` follows the in-repo `packages/config/test/gen.ts`, and no
third-party code was copied. Rule 15 does not apply.

Deviations:
- Cell outcome: a cell counts the outcome of the whole (expression, record) pair, as the brief
  words it. The cell "empty intersection" is per field class: an `and` whose own reduction has an
  empty set on a field of that class. Its true outcomes come from an enclosing `or` that holds
  through another branch. The cell "nested `and`" is an `and` below the root, counted for each
  class of the fields under it. Both are recorded in `docs/DECISIONS.md`.
- The KM1 "differences" also count a case where either side throws. None did.

UI deferred: none (no screen in this step).

Skipped: none.

For the reviewer: this step and TS9MS01 together are the subject of the section-12 independent
review the brief describes. The Fable look at both is still owed (`autobuild/CHAIN.md`).
