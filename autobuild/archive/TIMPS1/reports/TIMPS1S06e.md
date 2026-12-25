STATUS: DONE

# TIMPS1S06e: two tables of one name are not one table

Built: the four rules in `placeOf` (`packages/server/src/intake/stage.ts`), used by `beginObject` and `replacedBy` alike; the note of every replacement, written in the commit that begins to empty the old table; `RunView.replaced`. No migration.

## Done when

1. `pnpm test packages/server/test/intake/stage.test.ts packages/server/test/intake/collect.test.ts packages/server/test/intake/collect-job.test.ts`: 118 of 118 passed. Each case the brief lists is there, most in `collect.test.ts`, "two tables of one name" (10 tests).
   - The limits: the tests that collect one workbook at a time set the limit of rows to exactly what `replacedBy` foresees and compare it with the rows there at the end. The cut, the broken-off runs and the cases within one collect do not measure this one by one; there the older limit tests and "`replacedBy` tells what each table replaces" in `stage.test.ts` stand for it.
   - The cut: a collect killed at its first, second or third commit in turns names each replacement once, with the rows of before.
2. A run cancelled or failed after its first workbook: the next collect keeps both (two tests). The tests of the row checks that the review of S06d added are unchanged and pass.
3. Each rule taken out in turn, then put back:

   | Case | Taken out | Result |
   | --- | --- | --- |
   | contacts and companies, both `Sheet1` | a name alone is the table again | fails (7 tests in all) |
   | companies read again | rule 1 | fails (7) |
   | november and december | rule 3 | fails (4) |
   | corrected `contacts.xlsx` | rule 2 | fails (4) |
   | two different `export.xlsx` | the half of rule 2 | fails (2) |

   Also tried: "more than half" for "at least half", any file name for the same one, the old name shown for a numbered table, and no check for tables the run made itself. Each fails one test. Rule 3 asked for known names too failed none, so I added an assertion for it in `stage.test.ts`; I did not try that change again.
4. `node autobuild/steps/timps1-gate.mjs cases 1 11`: `timps1-gate cases: ok`, exit 0. `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/collect.slow.test.ts`: 6 of 6; 250,000 rows in 13.0 s of job time, the same rows after 20 kills, longest slice 9,112 ms.
5. `pnpm test packages/server/test/intake packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/api-contract`: 20 files, 1,266 tests passed.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
7. `docs/DECISIONS.md` has four `TIMPS1S06e` lines; the first names Q40.106 and part-40-core section 3 as corrected, decided by the chain session. The sentence in `docs/ARCHITECTURE.md` is corrected.

Points 4 to 6 ran before one last small change (`shownName` in `stage.ts`: a caller that names its key may leave the name empty, as before, with an assertion). The files of point 1 and the whole verify ran after it; the slow test was not repeated.

Verify: exit 0 in 1393 s

That is the reviewer's run, after the review changed `stage.ts`: 65,858 tests passed, 48 skipped. The builder's own run before it: 1589 s, 65,857 tests passed, 48 skipped. As the coordinator asked, right before it I dropped only the database `erp_test` (1,239 MB) and ran `pnpm db:setup`, which made it again, and `pnpm db:migrate`; nothing else ran beside the verify, which took 1589 s.

Added to verify: 0.0 s

That is what the gate prints, because it counts new files only. The new tests stand in files that existed: about 10.9 s in that run, 9.6 s in `collect.test.ts` and 1.3 s in `stage.test.ts`.

`timps1-gate fences`: ok.

For the screens: every run in `intake.runs.get`, `intake.runs.cancel`, `intake.projects.get` and `intake.projects.update` (`runs[]`) has one more member, always there:

```ts
replaced: {
  count: number;            // all replaced tables
  tables: {                 // the first 200 of them
    table: string;          // the key, as in objects[].key; the table keeps it
    by: 'signature' | 'file_name';
    rowsBefore: number;
    rowsAfter: number;
  }[];
}
```

- `{ count: 0, tables: [] }` when nothing was replaced, and for every other kind of run.
- `signature`: the same columns. `file_name`: other columns, in a file of the same name with at least half of the old ones.
- `rowsBefore` is 0 when the old rows counted no more (file removed or failed, or an earlier run broke off in that table).
- `rowsAfter` is 0 until the table is read to its end, and stays 0 when its file failed or the run ended before that: the old rows are gone and nothing usable stands in their place. The person should be told that.
- What the table is called now is `objects[].name`. A second `Sheet1` has the key and the name `Sheet1_2`.

## Seen, not changed

- A known name is the key, not the name shown. `december.csv` that replaced `november` by its columns, sent again with one more column, becomes a second table that is also shown as "december" (as the report of S06d describes). Nothing is lost, but the two look alike.
- Two different workbooks with the same sheet name and the same columns, collected at different times, are one table by rule 1; it is said.
- A sheet really called `Sheet1_2` counts among the numbered tables of `Sheet1`: with the same columns, or in a file of the same name with half of them, it is replaced, and it is said.

Deviations:
- "Same columns before file name, then the lowest `object_no`": among tables with the same columns, one from the same file or a file of the same name wins before the lowest number. Otherwise `b.xlsx` read again would replace the table of `a.xlsx` when both have the same columns.
- Outside "Owns": `packages/server/src/jobs/intake-sweep.ts`, one line. The sweep ends stalled and paused runs itself and later clears `progress`, so it copies what was replaced into `counts`; `sweep.test.ts` checks it.
- Two expectations of `stage.test.ts` changed because the rules changed: a known name with other columns and no file is now `things_2` and `twin_2`, not the table of that name.
- The collector no longer passes the key when it begins a table again that went out of date while it was read; `placeOf` finds the same table by the file it came from.

Skipped: none.

Rule 14: nothing searched, the step has no generic piece. Used: `tableSignature` and `signatureHash` of `@erp/intake`, also to compare single names.

Rule 16, for `autobuild/UI_DEFERRED.md`: TIMPS1, TIMPS1S06e: after a collect, a list of the replaced tables with why and their rows before and after, and "and n more" when `count` is over 200; calls `intake.runs.get` and `intake.projects.get`.
