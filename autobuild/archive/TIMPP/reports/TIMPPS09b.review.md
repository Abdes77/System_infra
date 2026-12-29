# TIMPPS09b · review

The builder's eight repairs hold. The same attacks, taken a little further, found three more faults, one of them reachable by a plain CSV file. All three are repaired. No frozen contract file changed, no file was copied.

Verify: exit 0
Verify time: 1345.6 s

The full verify ran over the final code, tests and decisions; afterwards only this report was written. 65,963 tests passed, 48 skipped; 1,636 test files passed, 26 skipped.

## Found and changed

1. **Medium: a few padded headers emptied the plan of the other tables.** The builder's repair 6 covered a giant table name, not a giant header. `Person ID` followed by blanks still counted as `Person ID`, and the plan holds a header as written. With one such header of 600,000 signs the ledger sample gave a plan without any object. The CSV reader keeps the blanks (tried with 60,000; it cuts at 100,000), so a few padded columns in one file are enough.
   - Now a header of over 10,000 signs as written is no name: no group has it, the rules do not see it, and it is open as `column_unmatched`. A table that needs it to be recognised is `type_unknown`. The other tables keep their fields.
   - Changed: `profile-match.ts` (`nameOf`), `profile-plan.ts` (`proposeUnknown`, `proposeOthers`).
2. **Medium: 44 s for one choice whose option the workspace lacks.** 500 cells of 100,000 signs that each stand for 18 letters were written out one by one (`writtenWords`). The builder bounded this only for choices with an override. Cells of over 200 signs are now passed over, since no option can have such a label: 3 ms.
   - This also repairs a lost value. When the first spelling in the file was over 200 signs (`Won!!!…`), the option left the map and its rows had no stage. The option now gets the next spelling found, else the profile's.
3. **Low: an exception for one giant cell in an override.** 32 million such signs gave `Invalid string length`. The length is now checked before the text is written out. No reader gives such a cell.

Tests in `profile-edge.test.ts`: three new titles `edge: …`, and one case added to the existing title on cells of 100,000 signs. All four fail on the builder's code and pass now; the file has 28 titles. Two lines were added to `docs/DECISIONS.md`.

## Checks after the change

- The step's checks: exit 0 each, 2,525 tests passed. `--only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm exec tsx tools/kpi/crm-exports.ts --print --gate`: exit 0. The `READINGS` line equals the builder's: every system 100 % recognised, 0 wrong, 100 % rows, 100 % columns.
- 50 tables of 500 columns and 1,000 rows: 3.0 s in a run of the profile tests alone.
- `surface.test.ts`: no change since the merge `6dbd4b537`.

## The builder's report

- **Two tables of one name.** "Neither is planned and both are `type_unknown`" holds for its sample only. No profile recognises them, but the rules may plan the first and leave the second as `type_unknown`; I saw both outcomes with two small tables in either order. Left as it is: `proposePlan` also takes the first, and `nameTables` in `@erp/intake-files` gives each table a name of its own.
- **The 10 s test** also passes on the code before the step, as the builder says. Left: it still guards the limit.
- **`other` of a choice that further columns decide:** agreed, rule 3 of TIMPPS02b says so.

## Checked, no change needed

- `isAccepted` with only the named columns and field, against every check in `planIssues`: nothing that can be an error is hidden by the smaller input.
- The keys of `combined` against `findOption`: a key of a doubtful form never stays, so no row gets another combination's option. Two keys that differ only in a sign such as `+` may both be left out; those rows then say `unknown_option`.
- `reserved`, `settleMatch`, `indexed`, `fileNameForms`: read, right.
- Long cells of digits, blanks, commas, dots, minus signs, `a;` and ligatures in amount, date, number and tag columns, 1,000 rows: planned in at most 1.4 s.
- A header `~profile anchor 1`, the name used inside `proposeUnknown`: it is open and takes no field.

## Known, not changed

- Many headers just under 10,000 signs in one table can still fill a plan; the last tables then lose fields first. That order is rule 8's.

## Fault for the chain session

- `proposePlan` in `packages/intake/src/propose.ts` (not ours) puts a header into the plan as written, whatever its length, and its `fitBytes` then takes fields from the last tables. Called without a profile, it should have fault 1 too. This is from reading the code; I did not run it alone.
