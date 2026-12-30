# Review of TS9CS04: two group keys from stored totals

No fault found in the product code. One test proved less than its sentence; it was strengthened.

## Found and changed

1. **Low, test only.** `thenby-kinds:` in `packages/records/test/rollup/store-then-by.test.ts` showed that a stored computed field as second key is live, but no rollup held that field, so any field outside the rollups would have passed. The case now also builds a rollup by choice and that field while the field is a plain number (the definition hash does not contain `computed`, so the hash stays valid), shows that it answers the plain type, and shows that the type with the formula goes live with advice `group`. It passed at once on both storages; no code had to change.

## Checked, nothing to change

- **No answer without the match for both keys.** `answerFromRollup` has one caller, `totalsWithRollups`, and runs only on a plan of `matchRollup`, which receives `[groupBy, thenBy]`. `groupsOf` gives no plan when either key is not a dimension or a period of the date field. `key2` takes the second group of the plan and has its own column and choice positions.
- **The caller's own rule decides each time.** `access.read` is reduced anew for every request; a rule with `via`, or one that does not reduce, is live. A stored answer does not enter the totals memory.
- **Refusals come first.** `totalsParts` (the live path's own function) runs before the stored totals are read. A hidden second key is `unknown_field` with no statement sent, also when it is a dimension; the test compares it with an unknown field.
- **Unknown members.** The constant `KNOWN` covers `TotalsQuery`, `GroupBy` and `Measure`, each form of the union included; a new member is a type error. `records.totals`, the portal's totals and `convertedTotals` take `fresh` and `convert` off before the store, so the check does not send their queries to the live path.
- **Tests against the brief.** Every tag is there, and the expected pairs equal those of `totals-then-by.test.ts`. The two changed TS9B cases in `store-answer.test.ts` still prove advice `group`. The oracle's `read and export` shape has the form `joinRules` of `packages/permissions/src/policy.ts` gives for two conditions. The first `TS9B-KT2` line is unchanged, and it is the only one `tools/kpi/totals.mjs` parses.
- **Security, stubs, copies.** No record value in a log or an error, no stub, no copied file, no second implementation of something that exists.
- `docs/ARCHITECTURE.md` still says "`thenBy` is computed live" (section "Stored totals in the record store"). The builder reported it for TS9CS12; the file is closed to this step, so it stays.

## Frozen files changed by the step

- `docs/contracts/records.md` (§6.7, one sentence): "A query with `thenBy` is answered from them under the same rules, both group fields included." Read against the code and against `docs/contracts/permissions.md` §5.2: it is right. The record line in `docs/DECISIONS.md` and the entry in `tools/contract-frozen.json` carry the file's present sha256 (`6870073b…`).

This review changed no frozen file and no path closed to the builder.

## Run after the change

- `pnpm test:rollups`: 17 files and 673 tests passed in each layout; in each `TS9B-KT2: 5129 comparisons, 0 differences, 1407 live`.
- `pnpm test packages/server/test/totals/request.test.ts packages/records/test/rollup/store-then-by.test.ts`: 36 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node tools/checks/frozen.mjs`: 54 files match.
- Not run again: the full `pnpm verify` (`autobuild/steps/TS9C-common.md` leaves it out for reviewers), the rest of `packages/records/test` and the contract tests; only one test file changed.
