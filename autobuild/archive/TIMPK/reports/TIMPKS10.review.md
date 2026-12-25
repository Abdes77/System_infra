# TIMPKS10 review

The step's own repairs, its 13 exports and its tests hold: nothing in them was wrong. The changes below settle the eight `Test findings:`, seven in code and one left as it is. Each decision except the unchanged limits has a `TIMPKS10: (review, …)` line in `docs/DECISIONS.md`.

Figures lowered: finding 1 alone (H7) lowers KIMP2b, as the step's trial of it had shown. Columns that were filled by their kind alone are now questions. All tables: right 78 to 76.4 %, type 83.6 to 81.9 %. Fresh tables: right 49.2 to 45.2 %, type 66.6 to 61.9 %, wrong 1.6 to 0 %. Held-out tables are unchanged. Every limit that was met is still met; the two fresh figures under their limits were missed before and are now further under.

READINGS {"KIMP2a":100,"KIMP2aHeldOut":100,"KIMP2b":{"right":76.4,"wrong":0,"type":81.9},"KIMP2bHeldOut":{"right":75.1,"wrong":0,"type":80.9},"KIMP2bFresh":{"right":45.2,"wrong":0,"type":61.9},"KIMP9":0}

## Findings decided

1. **H7, a named header nobody knows (high): changed.** `Revisorns mejl`, `Hyresvärd telefon` and `Contract PDF` filled the organisation's e-mail, telephone and web page with nothing open. The kind alone now fills a field only for a column without a header (`column_<n>`, or only signs). `Reach` and `Dial` are the price. The member `ended` of a choice had no use left and is gone.
2. **A type by the wording of one label (medium): changed.** The margin must hold a second time with key, label and concept counted alike. This differs from the proposal (0.9 for all, one margin): the old margin stays as well, so the rule can only open more tables and no O1 test had to change. The limits 0.45 and 0.05 and the answer of `rankTypes` are as before.
3. **`C#` became `C`, `A+` `A`, `>10` `10`, `-5` `5` (high): changed.** Options are equal only when such signs are equal too. Added to the proposal: `~ ± ≤ ≥` and currency signs. A minus counts before a number and at the end. `Won!` is still `Won`.
4. **A cell in the path of an option's issue (medium): changed.** `planIssues` names the entry by its number. The `path` of a `planSchema` error still holds the key; its comment now says not to log it.
5. **Number signs from the sample (high): changed.** When the sample holds whole numbers alone, all cells of the column are read, and a `1.234` that may be 1234 leaves the column open unless more cells prove a decimal point.
6. **Birthday with a year of two digits (medium): changed.** It stays open, by the concept of the column or of the field, and becomes no new field.
7. **Extension or words after a telephone number: left.** The number is right, the inbox reads it the same way (`normalizePhoneKey`), and an issue would lose the number too.
8. **`Kontraktsnummer` against `Kontaktnummer` and the like (medium): changed, in code and not in the dictionaries**, which have no concept for a payer or a minimum. The part before a known word in a dictionary word is a known word (`kontrakt`; `Kontrakt` had matched `Kontakt` too). Pairs in `-er`/`-or` and `-ee`, `mini-` and `maxi-`, `in-` and `ut-` are no misspellings of each other.

## Tests changed

- `headers.test.ts`: four H7 tests, and two more for their meaning, use columns without a header; one new test pins the named ones as open.
- `plan.test.ts`: four expected paths have the entry's number.
- `transforms-run.ts` (T12): `c` now finds `C`; the case of a shared form uses `North/South` and `North South`; eight cases for signs are new.
- `edge.test.ts`: 14 more tests, 107 in all.
- No fixture changed: their expected fields are still the right ones, the rules just reach fewer of them. The fresh and held-out tables were not opened.

## Left as it is

- A list with only `Name, Status, Amount` is taken for sales with nothing open. The brief rules out a limit or a word list for it; the person sees the type before the import.
- 200 tables of 500 unknown headers against 50 large types take about a minute, by the step's measurement. It grows with the number of tables only.
- Design 14.3 of `docs/design/part-40.md` still says map keys are "compared after `normalizeHeader`" and gives the kind as a reason without the limit to columns without a header. A step may not edit that file.

## Checked

All 14 checks of the step were run after the last change and exit 0. For the KPI comparison, which reads the `Figures lowered:` line of this report, a trial file with that line stood in. The full `pnpm verify` was not run, as the brief says. No file was copied, no package added, no frozen contract file changed.
