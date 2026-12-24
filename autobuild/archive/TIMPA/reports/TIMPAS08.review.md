# Review of TIMPAS08 · Harden

Three problems found and repaired, none of them serious. The step does what its brief asks.

## Found and repaired

1. **Medium-low, a wrong value without a mark** (`packages/server/src/intake/ai-map-answer.ts`, `provenSigns` and `provenOrder`). This step reads at most 10,000 different cells for the signs of a number. When none of the cells read differed between the two readings, the signs counted as proven, also when the cells that do differ were not among those read. A few `1,234` in a long column of other text were so taken without a mark, against the step's own line in `docs/DECISIONS.md`. The order of day and month had the same gap past 1,000 cells since TIMPAS07; there the date was taken without a question. Now a part of the cells proves nothing by its silence: the number is marked `signs`, the date is `order_unproven`. Test: `limit: cells that were not read leave the signs and the order of dates open`.
2. **Low, tokens counted that nobody spent** (`packages/server/src/intake/ai-map.ts`, `fallbackModel`). With one model for both asks (`AI_TASK_OVERRIDES` or `AI_BEDROCK_MODEL` naming the fallback model) every refused first request was counted as a declined turn before it, about 2,000 tokens a call in the test. Such an error now counts as one of the first ask. The case is in the test `limit: a declined turn whose second model refuses the request is counted`, on both routes.
3. **Low, the contract said too much** (`Taken.check` in `ai-map-answer.ts`). `unread` was described as "no cell gives a value", but only the first 1,000 filled cells are tried. The comment says so now; the behaviour is unchanged.

With the builder's two source files put back for one run, the tests of 1 and 2 failed (three failures); with the repairs they pass. Two lines were added to `docs/DECISIONS.md`.

Tests corrected: none. No line of a test that existed before the step was removed or changed; I added to the step's own new file only.

## Checked and found right

- The limit of 1,200 columns: a table that was let go never comes back, and one that stays keeps its place, since a table whose type gets known has no more open columns than before (empty columns are never open). A failed turn and an answered one cut alike.
- Every line under `Left for TIMPAS08:` has its answer in the report, with a test where something was repaired.
- Items about nothing that was asked: they take no place, and as many as columns were asked are told.
- The tests assert what their titles say. Timers and listeners are really counted, and usage is read back from the database once.
- No unused export in the six files, each has a header that says what it is for, and no object of the CRM template is named. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed.

## Left open

The list in the builder's report stands. Added:
- Low: a column whose first 1,000 filled cells give no value, and a later one does, is marked `unread` all the same. TIMPS1 should word the mark as "look at this", not as "no cell can be read".
- Low, by reading only: the misfit of a fallback model is known by the model's name in the answer (TIMPAS07). If the provider answers with a longer, dated name than the one that was set, the declined ask before it is not counted.

## Checks

- `pnpm test packages/server/test/intake/ packages/server/test/ai-eval tools/kpi/test/intake-map.test.ts`: exit 0, 723 tests passed (75 of them in `ai-map-limits.test.ts`). The figures of the fresh tables are those in the builder's report.
- `node tools/kpi/intake-map.mjs --print --gate`: exit 0, KIMP8 100 % (30 of 30), KIMP2 no value (not live).
- `node tools/verify.mjs --only typecheck`, `lint` and `check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says; the builder's log is of before these repairs.
