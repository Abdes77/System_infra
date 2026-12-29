# TIMPKS04 review

## Problems found and changed

1. **Medium: a percentage could be imported as money.** `Discount`, `Rebate` (en) and `Rabatt` (sv) stood under
   `money.discount`. Under D1 `Discount %` is the same header, a `money` field accepts a column of plain numbers (H3 of
   TIMPKS05), and 10 per cent would become an amount of 10. The step had left out `VAT`, `Moms` and `Tax` for this very
   reason. Removed; `Discount amount`, `Total discount`, `Rabattbelopp`, `Rabatt kr` and `Total rabatt` stay.
2. **Low: `Arbetstitel` under `person.job_title`** is Swedish for a working title, not a job title. Removed.
3. **Low: `Tilltalsnamn` under `person.first_name`** often stands beside `Förnamn` in Swedish files; two columns with one
   concept take the field from each other. Removed, by the step's own rule in `docs/DECISIONS.md`.

Added: one `D2:` test for these words, and one line in `docs/DECISIONS.md`.

`Headers:` now en 757, sv 595 (73 concepts each); the counts in `TIMPKS04.md` are from before this review.

## Checked, no change needed

- Every header of both files, read by hand against D1 to D5; the fixed concept names; `record.end_at` as an added concept.
- `loadDictionary`: merge order, tags, unknown languages, no prototype, frozen; `headerKey` against H1 of TIMPKS05.
- The tests prove both refusals on made-up and real files. No frozen contract file changed; nothing was copied.
- The builder's log ends in `exit 0` (1553 s). It covers the tree before this review.

## Note for TIMPKS05

`Kontaktdatum` and `Kontraktsdatum`, like `Kontaktnummer` and `Kontraktsnummer`, have a likeness of about 0.86, over the 0.85
of H6. `Kontaktdatum`: `Senaste kontaktdatum` makes only a match on whole words safe, `kontaktdatum` being a known word there.
`Kontaktnummer` is in no header, so against a field labelled `Kontraktsnummer` it would count as a misspelling. It has
no single usual meaning, so it is not listed here; H6 needs a test for it.

## Commands run after the changes

typecheck, lint and check (`tools/verify.mjs --only`): exit 0. `pnpm test packages/intake/`: 9 files, 507 tests passed. Label
count (21 tests), concept count, browser bundle, file list and both report checks: exit 0. The full `pnpm verify` was not
run, as the brief tells the reviewer. No fixture was opened.
