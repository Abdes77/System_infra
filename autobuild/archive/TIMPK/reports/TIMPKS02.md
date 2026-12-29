STATUS: DONE

# TIMPKS02 · Fixtures first: targets, scorer and the English tables

`packages/intake/test/` has three made-up targets (`fixtures/targets.ts`), 21 English tables (`fixtures/tables/english.ts`
14, `fixtures/held-out/english.ts` 7), `fixtures/index.ts`, `fixtures/types.ts`, `fixtures/show.ts`, the scorer
(`score.ts`) and the tests `fixtures.test.ts` and `score.test.ts`. No detection or matching code exists, and nothing
asserts KIMP2a or KIMP2b. Ten lines in `docs/DECISIONS.md`.

Verify: exit 0
Verify time: 1400 s

Counts:

| | tables | columns | with a field | person | organisation | sale | no type |
| --- | --- | --- | --- | --- | --- | --- | --- |
| all | 21 | 221 | 139 | 8 | 6 | 5 | 2 |
| of them held out | 7 | 75 | 51 | 3 | 2 | 2 | 0 |

| kind | all | held out | kind | all | held out |
| --- | --- | --- | --- | --- | --- |
| text | 83 | 30 | email | 15 | 6 |
| longText | 3 | 1 | phone | 15 | 5 |
| number | 17 | 5 | url | 5 | 2 |
| money | 8 | 3 | choice | 25 | 9 |
| date | 15 | 5 | multiChoice | 3 | 1 |
| dateTime | 6 | 2 | identifier | 19 | 6 |
| boolean | 5 | 0 | empty | 2 | 0 |

## Done when

- `pnpm verify` exits 0: run once in the background to its end; `Test Files 1359 passed | 26 skipped (1385)`,
  `Tests 50208 passed | 46 skipped (50254)`, `verify: ok in 1400.2 s`, `exit 0`. The 26 and 46 skipped are the same
  numbers as in TIMPKS01's report; none is in this package.
- `fixtures.test.ts` and `score.test.ts` pass with the titles above, nothing skipped: the step's two label checks print
  `21 tests passed, every label counted` and `8 tests passed, every label counted`. `pnpm test packages/intake/` passes.
- `Counts:` above.
- The step's other checks (typecheck, lint, check, the file list, the numbers check): exit 0 each, before the full verify.

Verify notes: none, the first full run passed.

Rule 14: not searched. Fixtures and a scorer are specific to this product; nothing was copied, no dependency added.
The cells come from a throwaway seeded script outside the repository; headers, value pools and expectations are written
by hand.

Deviations:
- `rows` has one mark the brief does not name: `⏎` inside a cell becomes a line break in `toTable`. Without it no
  fixture could hold a cell with a line break, which design 14.3 makes a sign of `longText`.
- The two interfaces are declared in `fixtures/types.ts` and exported again from `fixtures/index.ts`, so that the table
  files do not import the index that imports them.
- Two date patterns are combinations the brief's list does not spell out: `d-MMM-yyyy` (en-10) and
  `yyyy-MM-dd HH:mm:ss` (en-07).

For the reviewer, where neither brief nor design settles a reading (each has a line in `docs/DECISIONS.md`):
- few-valued columns of numbers and e-mail addresses keep that kind and are not a `choice`;
- whole numbers with a leading zero are an `identifier` without `decimal` (en-13 "Billing Zip");
- `£` counts as one currency (`GBP`), `$` stays a sign (this one is only in the fixtures, not in DECISIONS);
- numbers with a percent sign and 1/0 for yes and no do not occur in the English tables, so the measure says nothing
  about them.
- Known limits of the set: no held-out table has `type: null`, and none has a `boolean` or `empty` column. The names,
  towns and postcodes are drawn independently, so a postcode does not belong to its town.
- `fixtures.test.ts` holds its own simple conditions for each kind to check the expectations. They are not a detector to
  copy: they are given the expected kind and only confirm it.

Skipped: none.
