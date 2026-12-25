# Review of TIMPAS06B · The ceiling, and the tuning

Two problems repaired, both in the tests and their words. Four more are in `src/intake` or in how the ceiling is read. They are left as they are, because the brief says that nothing in `src/intake` changes after the fresh run unless an exception is thrown. TIMPAS07 owns that source next. The figures of the ceiling and of the fresh tables did not change.

## Repaired

1. **Low: the ceiling could miss a lost answer.** `missesOf` in `packages/server/test/ai-eval/intake-map-figures.ts` passed over a column that was asked, whose right answer was lost and where the wrong field of the rules stayed. The brief asks that every right answer for a column asked is in the plan. It is a miss now, with the merge's code. A test in `intake-map-ceiling.test.ts` ("finds a lost answer, a wrong type and a field that became wrong") has the case. No fixture table has it today, for the rules map nothing wrong there.
2. **Low: words about a held-out table.** The exception in `intake-map-ceiling.test.ts` and its line in `docs/DECISIONS.md` described how the cells of the held-out column are written. The brief allows code and count only. Both now say only what the code means. The builder's report names no more than the missing pattern, so it needs no change.

## Found and not repaired

Risk: each of the first three was run through `mergeProposal` on invented cells.
- **Medium: a date order that the cells contradict is taken without a mark.** `patternOf` in `packages/server/src/intake/ai-map-answer.ts`: when the profile has no pattern, one cell that reads is enough. For `03/04/2024`, `05/06/2024`, `25/04/2024`, `7 maj`, `2024-05-06` and the answer `MM/dd/yyyy` the item is taken, the question is closed, and the first cell becomes 4 March, although `25/04/2024` shows that the day comes first. Before this step any allowed pattern was taken, so it is better than it was. Proposed: refuse a pattern when the same one with day and month exchanged reads more cells, and leave the order open when both read as many. This belongs to attack 8 of TIMPAS07.
- **Medium: a number or an amount is taken when its signs read no cell.** `provenSigns` calls it proven when neither reading reads anything. `10-20` as a number and `12,5 mkr` as money are taken and give no value. The builder reported this. Proposed: drop the item with `signs_unproven` when no filled cell reads.
- **Medium: a phone column is taken when no number is valid in the workspace's country.** `(212) 555-0142` in a Swedish workspace is taken and gives no value. The rules do the same, and the answer has no member for a country, so no model can say it.
- **Medium, about the reading of `Ceiling:`.** The scorer looks at the field and not at the values. I applied the plans with the right answers to the 61 tables, one a file, for columns that fill a field of the workspace (references and users left out). No cell reads in 8 of 228 such columns of the open tables and in 7 of 132 of the held-out ones. With the rules alone it is 7 of 175 and 5 of 99. All 8 of the open tables are phone numbers read as Swedish; for the held-out tables I looked at the counts only. One more open column, an amount, reads 4 of 14 cells. So 99.7 % is the share of columns with the right field, not of columns whose values arrive.

For TIMPK: the rules give a phone column the workspace's country even when no number of it is valid there (7 columns of the open tables). An open question would serve the person better.

## Checked

- The brief, the whole diff, all of `ai-map-answer.ts`, the system text against the merge rule by rule, `settleTypes`, the scorer, `expectedAnswer` and the transforms of `@erp/intake`. I found no sentence of the system text that the merge contradicts.
- `boolean` from pairs: the words in the plan are the file's own cells, the pairs can only name values that were shown, and `true` and `false` are the only options. `+` and `-` stay apart.
- The ceiling and rules-only figures of the report came out the same when I ran the ceiling test, and the system text has 7,040 characters. I did not measure the request sizes again, nor the calls of the 55 quality cases.
- No file of `held-out/` or `fresh/` was opened. My extra count above printed figures only for the held-out tables and did not touch the fresh ones. The fresh test ran again as part of this step's checks.
- No frozen contract file, no file of `packages/intake` and no copied file is in the change, so `THIRD_PARTY.md` needs no row. No secret, no stub.
- After the repairs all checks of this step passed: the ceiling test (5), the fresh test (2), all tests under `packages/server/test/ai-eval` and `packages/server/test/intake` (587), `node tools/kpi/intake-map.mjs --print --gate` (KIMP8 29 of 29, KIMP2 not live), `typecheck`, `lint` and `check`. The full `pnpm verify` was not run again, as the brief says for the reviewer; the builder's log ends with `exit 0` and is older than the repairs, which touch only two test files and one line of `docs/DECISIONS.md`.
