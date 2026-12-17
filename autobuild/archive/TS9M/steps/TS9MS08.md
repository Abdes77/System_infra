# TS9MS08 · The generated comparison of the reduction with `evaluate` (KM1)

## Outcome

A seeded generator of expressions, scopes and records lives in an importable test helper, and a
generated test proves on at least 20,000 (expression, record) pairs where `toConstraints` is not
null that `holds` equals `evaluate`, with 0 differences (KPI KM1, spec Q32.11), and that the pairs
really cover every reducible node of design 2.4 on every field class it accepts, with both
outcomes and boundary values. This is the proof that stored totals never widen or narrow a
caller's scope (design 5.2). TS9MS02 reuses the generator to prove its plan translation.

## Read

- `autobuild/SPEC.md` (Q32.11, KPI KM1); `docs/design/part-32.md` sections 2.4, 5.2, 9 (TS9M)
- `packages/records/src/rollup/constraints.ts`, `types.ts` (TS9MS01) and
  `packages/records/test/rollup/constraints.test.ts`
- `packages/records/src/expr/evaluate.ts`, `packages/records/src/contract.ts` (`FIELD_TYPES`,
  `FieldTypeKey`, `SYSTEM_FIELDS`, `Scope`, `ExprNode`)
- `packages/records/test/contract/support.ts`, `expr-cases.json` (`scope`, `records`), read only;
  `sampleSchema()` in `packages/records/src/testing.ts`
- `packages/config/test/gen.ts` lines 1 to 50 (the shape of an importable seeded generator)

## Owns

- `packages/records/test/rollup/gen.ts` (new): mulberry32 and generators of types, records,
  scopes and expressions, exported for this step's test and TS9MS02's
- `packages/records/test/rollup/generated.test.ts` (new)
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `packages/records/src/rollup/**` and `constraints.test.ts`: if the generator finds a difference,
  the reduction is wrong: report BLOCKED with the smallest failing pair (expression, scope, record,
  both answers). Never narrow the generator to avoid a difference.
- `packages/records/test/contract/**`, `docs/contracts/**`: frozen.

## The generator (`gen.ts`)

- Types: both sample types, plus a test-local type with one field of **every** `FieldTypeKey`
  (`orgUnit`, `multiReference`, `attachment` included, which `sampleSchema()` lacks).
- Records: every field type, system fields, missing values, money in several currencies, values
  equal to generated bounds, dates with years below 100 and `9999-12-31`, date-times at and off
  whole hours.
- Scopes: `user.id`, `now`, `today`, `page.*`, `vars.*` with fitting, unfitting and missing values.
- Expressions: every node kind of records.md §4.1, reducible ones about two thirds of the time,
  operands field / literal / variable, nesting up to depth 4.

## The test (`generated.test.ts`)

- Each reduction computed once and reused across the records.
- The pairs run in several `it` cases (chunks of the seed range), each well under 2 s; a final `it`
  asserts the totals and prints exactly two lines (plain digits, no separators):
  `KM1: <pairs> pairs, <differences> differences` and
  `KM1 coverage: <cells> cells, min <t> true and <f> false per cell, <b> boundary hits`.
- Asserted: pairs >= 20,000; differences = 0; every cell of a fixed list has at least 20 pairs with
  outcome true and 20 with false. The cells are (node kind, field class) for every combination
  design 2.4 and `FIELD_TYPES` ops accept: `eq` field-left and field-right, `in`, `or` union,
  `gt`/`gte`/`lt`/`lte` unflipped and flipped, nested `and`, and an empty intersection; at least
  500 boundary hits (a record value equal to an inclusive or exclusive bound).
- Every node kind outside design 2.4 drawn by the generator gives null (counted, asserted > 0).

## For the reviewer (independent review, `docs/REQUIREMENTS.md` section 12)

You review the diffs of **TS9MS01 and TS9MS08** together (`git log --oneline -E --grep 'TS9MS0(1|8)'`):
the reduction decides who may get an answer from stored totals. Examine, from design 5.2: every
accepted node of design 2.4 and its null and type rules against records.md §4.3 to §4.5; that
unknown nodes, operators, variables and members, money fields and null-valued variables are
refused; that `intersect` is exact; that `holds` reads values as `evaluate` does; that the
generator really produces the mix (look at the coverage line and the cell list, not only the
total) and cannot pass by drawing only easy cases. Your report states that it is the section-12
independent review of TS9MS01 and TS9MS08, and that a Fable look at both is owed (`autobuild/CHAIN.md`,
"Fable reviews wait for the owner").

## Done when

- `pg_ctlcluster 16 main start` ran first (`pnpm verify` and `pnpm test` need the local database).
- `pnpm verify` exits 0.
- `pnpm test packages/records/test/rollup` passes.
- The two KM1 lines meet the floors above; `generated.test.ts` takes at most 10 s in all and no case
  over 2,000 ms by vitest's JSON report (the plan's check runs it).

## Out of scope

Changes to the reduction (TS9MS01); the plan translation test (TS9MS02).
