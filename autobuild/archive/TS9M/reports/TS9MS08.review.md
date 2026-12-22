# TS9MS08 review

This is the independent section-12 review (docs/REQUIREMENTS.md section 12) of TS9MS01 and TS9MS08 together (commits 76c0926d and e5f8baee). A Fable review of both steps is still owed (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").

## Problems found

1. **Minor (test honesty), fixed.** In `packages/records/test/rollup/generated.test.ts`, a pair counted as a difference only when `live !== stored`, and `attempt()` turns a throw into the text `throws <message>`. So if `evaluate` and `holds` both threw the same message, the pair was not counted, even though the step report says a throw on either side counts as a difference. The condition is now `live !== stored || typeof live === 'string'`. No pair throws today, so the KM1 totals are unchanged.

No other problems found. Nothing in `packages/records/src/rollup/**`, `constraints.test.ts` or any frozen file was changed.

## What I checked

**The reduction (TS9MS01, `constraints.ts`).** I checked it against design 2.4 and records.md §4.3 to §4.5 as implemented in `check.ts` and `evaluate.ts`:
- **Shared rules:** it reduces the `checkExpr` plan, so it uses the same node typing, operator list, literal-fit and variable-binding rules as `evaluate`.
- **Refused nodes:** these give null: `not`, `ne`, `contains`, `startsWith`, `empty`, `hasAny` and `hasAll`; unknown nodes and operators, through `parseExpr` raising `ExprError`; field-against-field and value-against-value; money fields (`eq`, `in`, ranges); `or` of none; `or` over two fields or with a range child; and null, missing or unfit variables, including an unfit variable inside `in`. Unknown fields are refused too, through the typer.
- **Ranges** are accepted only on number, date and dateTime. Flipping is right (`FLIP`).
- **`meet` and `intersect` are exact for stored values:**
  - number compares by value and date compares as text, as `order` does.
  - dateTime constants must be canonical ISO text with a 4-digit year, so text order matches time order and text equality matches `Date.parse` equality.
  - A set met with a range keeps only the values inside the range; contradictions give an empty set or `'empty'`.
- **The one known gap** is an unreadable stored dateTime value. This is already in DECISIONS (TS9MS01), and §2.1 rules such values out at write time.
- **`holds`** reads values with the same `typeOfRecord`, `fieldValue`, `equal` and `order` as `evaluate`. A missing value or a multiChoice array never satisfies a constraint, matching `evaluate`.
- **Prototype keys:** `__proto__` as a key of `Constraints` cannot be reached, because field ids come from `newId()` and system names are fixed.

**The generator and the test (TS9MS08).**
- **Generator:** it covers every `FieldTypeKey` (`allFieldsType`), every node kind of §4.1, both operand orders, variables that fit, do not fit, are null or are missing, dates with years below 100 and `9999-12-31`, and date-times at and off whole hours. It is exported for TS9MS02.
- **The 65-cell list** is derived from `FIELD_TYPES`, with money left out. The test asserts that no cell outside the list appears.
- **Cell outcomes:** each cell counts the outcome of the whole pair. I measured each node's own outcome separately, with a scratch script outside the repo. The thinnest node cell still had 142 true and 2226 false (`eq` field-right on number), so the coverage is not carried by sibling branches.
- **Every kind outside 2.4** gives null and was drawn at least once.
- **`intersect`:** also with a scratch script, over 20,000 seeds I paired each reducible expression with a second reducible one. `intersect` + `holds` matched `evaluate(A) && evaluate(B)` on 136,240 pairs with 0 differences, including 1,578 `'empty'` results.
- **THIRD_PARTY:** mulberry32 follows the in-repo convention (`packages/config/test/gen.ts` and others). Nothing was copied, so no `THIRD_PARTY.md` row is needed.

## Commands run
- `pg_ctlcluster 16 main start`: "Cluster is already running."
- `pnpm test packages/records/test/rollup`: 2 files, 222 tests passed.
- `vitest run generated.test.ts`, JSON reporter: 11 cases, longest 271 ms, 1895 ms in all. Its output was `KM1: 55024 pairs, 0 differences` and `KM1 coverage: 65 cells, min 46 true and 262 false per cell, 1822 boundary hits`.
- `biome check packages/records/test/rollup/`: clean.
- `pnpm verify`: exit 0 (890 files passed, 17 skipped; 32636 tests passed, 30 skipped).

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by either step.
