# TIMPU2S05: review

No correctness or security fault was found in ordinary documents. Two slow paths, one swapped-column edge case and three gaps in the tests were found and fixed.

## Found and changed

1. **Medium: equal table names took quadratic time** (`bundle.ts`, `different`). The search for a free number began at `_2` for every table. 20,000 found tables of one name took 17 s in one blocking call, and `placesOf` walks the same again. The next number is now remembered for each name.
2. **Medium: finding the table to join was slow on hostile input** (`bundle.ts`, `matchColumns`). Every extracted table was compared with every found one, name by name. 2,000 found tables and 50 extracted ones whose 50 columns differ in case and in the last name took 3.6 s. Each found table's columns are now put in comparable form once and looked up by set. For this `comparable` of `names.ts` is exported (outside "Owns", one word and a comment). One new test covers 1 and 2 together: it runs in about 0.2 s, its limit is 2 s.
3. **Low: columns could be swapped on a join.** With found columns `PRICE`, `Price` and read ones `Price`, `price `, the first took the exact match of the second. Exact matches now go first for all columns. The state's own rule against similar names makes this unlikely in practice. Test added.
4. **Low: the budget test left out the opening.** The brief's "one of them at 4,000 output" includes the opening, which gains most (1,000 to 4,000). The test took the smallest piece only; it now includes the opening. It still holds over the 1,000 plans, so `openingOutput` stays at 1,000.
5. **Low: places were compared with the bundle by shape only.** The 1,000 generated cases now also check that a place stands exactly where a value does.
6. **Low: no test gave `estimateReading` a found table.** Added: the columns the opening is told of are counted in `tokensIn`.

`docs/DECISIONS.md` has one new line for 1 and 2.

## Checked, no change needed

- `toBundle` against the brief: order of tables and rows, continuations, `null` for columns added later, ignored cells, ids counted once (ids are unique in a piece, `answer.ts`), `__proto__`, inputs unchanged.
- `estimateReading` against the brief: factors, 400 turns, `over`, picture pages, `none`, minutes. By reading, the shortened list of lines for each piece gives the same request as the whole document; a test compares the two.
- No request, log or secret; no new dependency; nothing copied, so no `THIRD_PARTY.md` row. No frozen contract file changed.

## Runs

- After the fixes, the step's checks that apply before a commit pass: 38 tests in the two files (21 `bundle:`, 17 `estimate:`), test types, type-only imports, typecheck, lint and check. Lint failed once on the formatting of my test and passes since; `check` and typecheck ran before that formatting, which changed line breaks only.
- `vitest run packages/server/test/intake/documents`: 195 tests passed.
- The full `pnpm verify` was not run, as the brief says for the reviewer. The new join was not compared with the old one on generated input beyond the tests.
