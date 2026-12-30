STATUS: DONE

# TWS11S01c: `jsvat` in place of `stdnum`, and the check of personal numbers

## Built
- The patch of the first attempt, put back whole. New on top: Portugal and Ireland in `personalVatNumber` with their cases and header lines, and the longer decision line.
- The swap: catalog `jsvat: 2.5.4`, `allowedMajor` `jsvat: '2'`, `catalog:`, `ALLOWED_PACKAGES`, no subpath. `imports.test.ts` refuses `stdnum`, `stdnum/se`, `stdnum/gb`, `jsvat/` and `jsvat/lib/es6`.
- `packages/knowledge/src/profile/personal-number.ts`: `personalNumber` and `personalVatNumber`.
- `docs/DECISIONS.md`: this step's own line extended in place; the line of TWS11S01a stays.

## Done when
- `pnpm test packages/knowledge`: `Test Files 9 passed (9)`, `Tests 221 passed (221)`. `pnpm test packages/knowledge/test/profile`: `Tests 130 passed (130)`, all for the two functions. They cover right and wrong check digits, impossible dates, coordination and D numbers, legal entities of the four countries, each country of `personalVatNumber`, and 200,000 digits. The numbers come from generators in the test; the VAT numbers are also proven right with `jsvat`.
- Portugal: true for 1, 2, 3 and 45, false for 44, 46 and 5 to 9. Ireland: true for a second letter `A`, false for `H`, for no second letter, and for the old form with an `A` in second place.
- Run side by side: `node tools/verify.mjs --only typecheck`: `verify: ok in 142.9 s`; `--only check`: `verify: ok in 203.5 s`; `--only lint`: `verify: ok in 33.0 s`. No code changed after them.
- The plan's other checks pass: the corrected search for `stdnum`, the search for `export function personalNumber`, `pnpm install --frozen-lockfile --offline`, and the import of the four packages.
- `git diff pnpm-lock.yaml` holds only the entries of `stdnum` and `jsvat`; no other version changes.

## For the reviewer
- An Irish number without a second letter (the form before 2013) can still be a sole trader's personal number. Its form does not tell, so the answer is `false`; the header says so.
- Norway gives new number series with another check calculation from 2032 (Skatteetaten); the header says that they are not known here yet.
- The decision line names a second fork, `jsvat-next`, beside the brief's text: 3.0.4, MIT, not marked deprecated, no new version since April 2024. That `vat-validation` 3.0.0 is a fork of `jsvat`, first published in March 2026 by one publisher, was checked on npm and in its README. That its interface is the same was seen only in the README's examples.

## Reused
- `jsvat` in the test. Nothing was copied, so there is no `THIRD_PARTY.md` row. No package search for the personal numbers: the brief asks for own code from the authorities' rules.
- The sources of `stdnum` and python-stdnum were not opened. Web searches listed links to python-stdnum files, and the summary of the Irish search named the check alphabet of its VAT module; none of that was followed or used.
- Sources: cpr.dk (numbers without check digit since 2007) was read. The rest was seen only in search summaries: Skatteverket (day + 60), Skatteetaten (D number, 2032), a University of Oslo note (the Norwegian weights), an OECD sheet (Finnish century signs), the OECD's Portugal sheet and the Portal das Finanças (1, 2, 3 and 45). For Ireland the meaning of `A` and `H` came from Wikipedia; Revenue's own statement was not found, only its examples of the form. The Finnish check character is from my own knowledge (dvv.fi answered 403). Spain, Czechia, Bulgaria and Latvia are the brief's rules and agree with the forms in `jsvat`. The header names the authorities that publish the rules; their publications were not all read here.

## Deviations
- Sweden: the day is checked by the brief's ranges only, so 31 February passes. Twelve digits must start with 18, 19 or 20.
- Denmark and Norway: 29 February passes for a two-digit year 00, also where the serial means 1900. Finland uses the full year.

## Skipped
- None. The full `pnpm verify` is not run here (TWS11-common: TWS11S04z runs it).
