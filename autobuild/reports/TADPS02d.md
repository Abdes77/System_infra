STATUS: DONE

18 new account days with campaigns for visits, worked out by hand (DB-43 to DB-58 for TADPS09, DH-10 and DH-11 for TADPS08b), one present day corrected (DW-10), and the test asks for them.

Verify: exit 0 in 1285 s (1559 test files)

## Done when

- **`days-cases.test.ts` passes and asks for the eight kinds**: `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/days-cases.test.ts`: `tadp-checks tests: ok`, 27 tests passed (24 before).

  | Kind | Cases |
  | --- | --- |
  | a mixed account on a Monday | DB-43; DB-45 with a lower total; DB-54 with a pause by line 5 on the same day; DH-10 as a whole day |
  | `visits` spends most of the money | DB-44 (it also has the most leads, and gets nothing for them) |
  | only `visits` on a Monday | DB-46, DH-11 |
  | one campaign for leads beside `visits` | DB-47; DB-48, where that one is locked |
  | T too small, the order between the three groups | DB-49 (without a lead before visits), DB-50 (visits before leads) |
  | two `visits` campaigns by clicks per spending, and a tie | DB-51, DB-52 |
  | a `visits` campaign is the last one | DB-53 |
  | starting again in the reverse order | DB-55, DB-56, DB-57 (room for one, two and three of the same four) |

  - Besides the coverage test, two tests work out from the input of every day which campaigns `move_budget` counts, and that no weaker campaign is kept while a stronger one is paused (the reverse for starts).
  - Six spoilt cases (a wrong count, two wrong pauses, a wrong start, the old DW-10, a weekly note taken out) each made a test fail; all were put back.
- **All present days looked through**: only DW-09 and DW-10 have a campaign with `countsLeads` false. DW-09 is a Tuesday about waste only and stays. DW-10 (one campaign for visits alone, a Monday) expected a finding of `move_budget` with `campaigns` 1; now it expects none. Its decisions are unchanged.
- **The line in `docs/DECISIONS.md`**: first of five new lines, with date and that the chain session took the decision; it names DW-10.
- `node tools/verify.mjs --only typecheck`: `ok in 22.8 s`; `--only lint`: `ok in 3.8 s`; `--only check`: `ok in 69.3 s`. After typecheck and check one type in the test file changed (a `readonly`); lint, the tests and the full run came after it.
- `node autobuild/steps/tadp-checks.mjs scope`: ok; `free`: ok; `frozen`: `595 cases compared`, ok.
- `save TADPS02d`: the line `Verify:` above, first run.

`--only typecheck` does not cover the tests; `tsc` over `days-cases.test.ts` with a temporary config (removed): no error.

## How the expected values were checked

Worked out by hand; `why` has the arithmetic. Then compared with the throw-away evaluator that the review of TADPS02b left outside the repository, to which I added the decision. All decisions and findings of the 118 days agree. The first comparison found one slip, DB-57: its clicks would have given an anomaly row on that day as well, so I changed the clicks of `a` in the input of DB-55 to DB-57. Limit: the added part is my reading of the decision, so this finds slips of arithmetic, not a misreading.

## Readings taken (in `docs/DECISIONS.md`), for the reviewer to look at first

1. **DB-58, the one that can be disputed.** When a cut below 5 % is not made, line 6 lowers the largest raise, also when that is of a campaign for visits. The brief says "no money moves between the two kinds" of step 4 and "nothing else changes: the 5 % rule"; I took the second for line 6. There the campaign for visits gets 1,064 instead of 1,071.
2. "Only `visits` campaigns" is said of all campaigns of the account. A locked campaign for leads is enough for a finding, then with `campaigns` 0 (DB-48). It changes no budget either way.
3. On a Monday with step 4 the budget of a campaign for visits carries `move_budget` too (Q41.1316, 7 goes by the day; DB-45).
4. In a tie the smaller id goes first in starting as well, as TADPS02b decided. No case has a tie in starting.

The Monday cases of TADPS09 switch both waste rules off. With them on, the whole day would also have the weekly `results_not_measured` row, which the budget step cannot give, and one case could not hold for both TADPS09 and TADPS08b. DH-10 and DH-11 have the rules on and hold that row.

Rule 14: nothing generic to search for: cases of our own rules. No new package, no copied file.

Deviations: none.

Provides:
- Cases DB-43 to DB-58 (`dayCases('TADPS09')`), DH-10 and DH-11 (`dayCases('TADPS08b')`); DW-10 now has `move_budget` with `holds: null`.
- No new export: `days.ts` and `day.ts` are unchanged.
- For TADPS07b: no finding of `move_budget` when every campaign has `countsLeads` false; else `campaigns` counts the judgeable ones with `countsLeads`.

Size: the test file grew by about 170 lines; the cases are not counted.

Skipped: none.
