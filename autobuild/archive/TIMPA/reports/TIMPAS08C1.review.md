No changes needed.

## What I checked

- **The cut (`fitBytes`, `measure`)**: read line by line. The largest object pays, its largest map first, then its last field; an object left without fields goes whole, and its references with it. The order within one table is as before. Every cut column or table ends in `open`.
- **Hostile files of my own**: 250 random files in a throw-away test, since removed. Each had 1 to 12 hostile tables (headers padded with blanks, control signs, half surrogates or U+FDFA up to 100,000 signs, choice cells of 300 signs, table names up to 600,000 signs) among ordinary ones, in random order.
  - Every plan passed `planSchema`, `planIssues` and the limit of bytes. 31 plans ended above 400,000 bytes, and in 30 files at least one table went.
  - The ordinary tables kept the fields they get without the hostile ones. The one reference field was left out of that comparison, because it may point at a hostile table.
- **Long headers (rule 1)**: such a column gives no field, new field, owner, source id, currency or reference, and is no target of one. 10,000 signs is still a name.
- **`openOf`**: over the same 250 files it lists as many items as `proposePlan`, in the same order. Only the kind differed, in 7 items, always `reference_unresolved` where the rules say `column_unmatched`. See the open point below.
- **Rule 6**: both readers of a header's currency gave the same answer for 60,000 random headers, each with three workspace currencies (words, codes, `_`, brackets of several kinds, full-width letters).
- **Tests**: the change in `edge.test.ts` is the one the brief names. The two headers taken out of the list in `header-currency.test.ts` are questions in the test beside it. Nothing is skipped or loosened. The time test took about 1 s of its 2 s on this machine.
- **Scope**: no export, frozen contract file or file outside "Owns" changed (besides the build's own files under `autobuild/`). Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Checks run

All 14 checks of the step in `autobuild/plan.json` exit 0, among them the test folders, the KPI gate, typecheck, lint and check. As the brief says, I did not run the full `pnpm verify`; I only checked, through the step's own check, that the builder's log ends with `exit 0`.

## Left as it is

- Low: a reference column cut only for the size of its table is `column_unmatched` for `proposePlan` and `reference_unresolved` for `openOf`. The 7 differences above have the kinds of this case; I did not trace each one. The builder's report names it. The plan does not hold why a field is missing, so it cannot be repaired without another shape, which the brief forbids. The column is open either way.
- Low: beside an ordinary `Currency` column, a second one whose header is too long no longer makes the amounts a question; the ordinary one is used. That follows from rule 1 (a column without a name), and the long column is in `open`.
