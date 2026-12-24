# Review of TIMPKS09E

No changes needed.

The code, the tests, the report and its `READINGS` line are as the builder left them. Two observations for the chain session are at the end.

## Point 5 judged anew, from the two columns alone

A script (removed again, not committed) printed only the columns that `scoreTables` counts as wrong. It gives the two columns of the report, both from the match by kind alone
(H7, score 0.6), in tables rightly taken as `organisation`.

- `Kontaktens mejl`: **ambiguous** holds. The dictionary gives `Kontaktens e-post`, `Kontaktpersonens mejl` and `Contact email` to the same e-mail field by concept. Opening this one spelling would make the rules
  inconsistent, not safer. The cause is the missing concept for a contact person's address, which the brief puts out of scope.
- `Direktnummer`: **ambiguous** holds. The header does not say whose number it is, and the type has one telephone field.
- Is it an excuse for a rule that will misplace the same column in a customer's file? Partly: the same two headers will get the same fields there. But H7 is a settled rule, pinned on purpose for named columns, and
  not plainly wrong for any file. Limiting it now would be a repair made after seeing two fresh columns. The report hands the case to the chain session with two ways out, which is the right place.
- The count in the report is right: on the 61 tables H7 fills one column with a real header, correctly; on the fresh ones two, both wrong. So of the three named columns it filled in all sets, two were wrong.

## The lower pair on tables that fit two types nearly as well

24,000 made-up tables of 3 to 22 columns (headers from labels and dictionary, up to 60 % unknown ones, against the three fixture targets), typed with both pairs:

| Columns | 0.5 and 0.1: right, open, wrong | 0.45 and 0.05: right, open, wrong |
| --- | --- | --- |
| 3 to 5 | 5,255, 693, 52 | 5,361, 587, 52 |
| 6 to 9 | 5,391, 609, 0 | 5,711, 289, 0 |
| 10 to 14 | 4,893, 1,107, 0 | 5,436, 564, 0 |
| 15 to 22 | 4,970, 1,030, 0 | 5,351, 649, 0 |

The lower pair added no wrong type here. The wrong ones that were printed are sales with a bare `Number` column, wrong with both pairs. The tables draw their columns evenly from one type, so this does not prove
much for a list that holds almost only shared columns.

## Checked without a finding

- **Limits.** Constants, the sentence of design 14.3, the chain D line and the report agree. With 0.5 and 0.1 put back, exactly the two tight `O1:` tests fail.
- **`types`.** Given types skip score, margin and bare-name rule and nothing else; references see them; unknown types never fall back to a ranked one. Two mutations are caught: without the own-property check 2 tests
  fail, with a fall-back to ranking 4 fail. `given` is absent in every other case. The file was restored after each mutation.
- **`kpi-mapping.test.ts`** asserts all three limits and `mappingFailures` equal to `[]`; nothing was loosened.
- **`tools/kpi/intake.ts`.** Only the detail text of KIMP2b changed; `pass` is still false for any missed figure, and the text has no `|`.
- **Scope.** Fixtures, scorers, `kpi-fresh.test.ts`, dictionaries, `autobuild/kpi.json` and `docs/KPI_LOG.md` are unchanged. No frozen contract file, dependency, copied file or secret.
- **Report.** The builder's verify log ends with `verify: ok in 1138.0 s` and `exit 0`.

## For the chain session

1. **H7 on named columns** (low to medium): see above. Worth settling before customers' files are read, because a wrong value costs more than a question.
2. **A type chosen by the wording of a label** (low). An exact key or label scores 1, a dictionary concept 0.9. With a margin of 0.05, a table of two columns that fit two types alike goes to the type whose label has
   the same wording for one of them. Tried: `Email`, `Phone` against two types that differ only in the key and label of the e-mail field (`Email` and `E-mail address`) scores 1 to 0.95 and gets the first type. With
   0.1 it took such a difference in every column. The fixture targets label their shared fields alike, so no figure shows this. It follows from the settled limits, so it was not changed; a caller that knows the type
   can now give it.

## Checks

All 20 checks of the step exit 0 on the unchanged tree. The full `pnpm verify` was not run again, as the brief orders.
