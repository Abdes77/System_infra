# TIMPS1S06e · Review

One problem found and repaired. No frozen contract file changed in this step or in this review. No file was copied.

## Found and repaired

**SHOULD, `packages/server/src/intake/stage.ts` (`placeOf`): a numbered table was not found again behind a free number.** The search among
`Sheet1`, `Sheet1_2`, `Sheet1_3` stopped at the first free number. Numbers can have gaps, because a number also counts as used while another
table is only shown under it. Example: `cards` is shown as `S_2`, so the second `S` becomes `S_3`; then `cards` is collected under its own name
again and `S_2` is free. The file of `S_3`, read again, became a new table `S_2` beside its old one: the rows stood in the project twice and no
replacement was said. The brief asks that such a file finds its own table. It is rare, since it needs a table whose shown name changed.

Now the search goes on behind the first free number, up to twice the number of tables plus one. A new table still takes the first free number.
The bound keeps a name such as `Orders_2024` from being taken for a number of `Orders` in a project with few tables.

Test: "finds its own number behind one that has become free" in `packages/server/test/intake/stage.test.ts`. It failed before the change
(`S_2` instead of `S_3`) and also checks that `replacedBy` foresees the same. `docs/DECISIONS.md` has a line.

I also refreshed the `Verify:` line of `autobuild/reports/TIMPS1S06e.md` with my run, as the brief asks of a reviewer who changes code.

## Seen, not changed

- Of several tables with the same columns the lowest `object_no` wins, as the brief fixes it, also over the exact name. A workbook with the
  sheets `Orders_2` and `Orders` in that order, both with the same columns, sent again with `Orders` alone, replaces `Orders_2`. It is said in
  `replaced`. Found by reading, not tried. Whether the exact name should win is for the chain session.
- The builder's order (same columns, then the same file or file name, then the lowest number) differs from the brief's. I agree with it:
  without it `b.xlsx` read again would replace the table of `a.xlsx` when both have the same columns.
- `december.csv` with one more column becomes a second table that is also shown as "december", as the step's report says.

## Checked, by reading

- `beginObject` and `replacedBy` both decide through `placeOf`, with the same source and the same taken keys.
- The note of a replacement is in the commit that begins to empty the table, so a cut loses both or neither; a second begin does not note it again.
- All ways a run ends (`moveRun`, `cancelRun`, the sweep) copy `replaced` into `counts` before `progress` is cleared.
- File names are compared as text, as columns of the same tenant and project; the source id is a query parameter.
- `RunView.replaced` holds table names, a code and numbers. The audit rows and events of these writes hold ids and numbers.
- 200 named tables with keys of 200 characters fit in the 1,048,576 bytes `progress` may have.
- The two changed expectations in `stage.test.ts` follow from the new rules; no test was weakened. No migration.

## Run

After the change of code:

- The three files of the first "Done when" item: 119 of 119 passed, run again after the restart of the container.
- `node autobuild/steps/timps1-gate.mjs cases 1 11`: ok. `collect.slow.test.ts` with `ERP_SLOW_TESTS=1`: 6 of 6.
- `isolation/procedures.test.ts`, `isolation/jobs.test.ts` and `packages/api-contract`: 1,032 of 1,032.
- `--only typecheck`, `--only lint`, `--only check`: exit 0 each.
- These last three points ran before the restart; the code has not changed since. I did not repeat the builder's trial of taking each rule out.

Verify: exit 0 in 1393 s

That is the whole run after the restart, on the new `erp_test`, with nothing beside it: 65,858 tests passed, 48 skipped. The copy
`.tmp/timps1-verify-TIMPS1S06e.json` is of this run. Added to verify: 0.0 s. The gate's `verify` and `fences`: ok.
