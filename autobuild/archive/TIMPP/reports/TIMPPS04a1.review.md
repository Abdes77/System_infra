# Review of TIMPPS04a1

Three problems found, all in the measure and its rules, none in the fixture data. All three are repaired, each with a test.

## Problems and changes

1. **Medium: importing a table that must be left out scored as a success** (`tools/seed/crm-exports-score.ts`). If a run made records from `tickets` (`profileTable` set, `type: null`), each of those rows counted as right, and with the table recognised the system could still pass. TIMPP-DETAILS B5 says such a table gets no object. A row from a left-out table now counts as lost. A sheet of no profile may still give rows. Test: `score: records of a table that is left out`.
2. **Medium: a run that names a column the export does not have was accepted in silence** (same file). If the runner of TIMPPS08b gave group ids (`phone number`) in place of headers (`Phone number`), a column with `to: null` that wrongly fills a field would never be judged. It is now an exception, as a run of an unknown export or table already was. Test: added to `score: every system for itself, and all together`.
3. **Low: any `limit` mark excused a repeated id** (`tools/seed/crm-exports.test.ts`). Only `client-rows` has that reason; a row marked `ids-joined` with an id used twice passed. Now only `client-rows` is excused. Test: `broken: an id used twice in a row marked for another reason`.

The tests of 1 and 3 were seen to fail with the old rule put back. That was not tried for 2.

`docs/DECISIONS.md` has one new line for the two scorer rules. The makers and the written files are unchanged.

## Checked and found right

- **Expected values.** A separate Python script, written from the tables of TIMPP-DETAILS D and E and sharing no code with the makers, read the four committed CSV files that give records and worked out ids, values, issues and `missingRequired`. All 173 rows agree with `expected/hubspot-en.jsonl`.
- **`write.ts`** run again changes nothing; 186,830 bytes together.
- `NEW_FIELDS` against section D; the shapes of `types.ts` and the scorer against E and F; the headers marked `memory` in the README against the HubSpot notes 2.3.
- Telephone numbers and domains are only from the ranges and names set aside. No code is imported from `@erp/intake` but types. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- No frozen contract file was changed, and no file under "Do not change".

## Checks after the changes

Every command of the step's checks in `autobuild/plan.json` exited 0: typecheck, lint, check (`selftest ok: 203 fixtures of 37 checks`), the two test files (`Tests 40 passed (40)`, `40 tests, every label counted`), the `tsc` of the track, the size, the file names and the report's `Limits seen:`. The full verify was not run, as the brief and TIMPP-DETAILS A say.

## Left as it is

- The scorer judges by column, as section F defines it. A template field the plan fills from a constant belongs to no column and is not seen.
- The test does not compare the content of an export's files with its `rows`; for `hubspot-en` the script above did. TIMPPS08b reads the files with the real reader.
- The builder's report gives the test counts of its own run (38 tests; now 40).
