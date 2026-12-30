# TWS11S01c · `jsvat` in place of `stdnum`, and the check of personal numbers

## Why

`stdnum` 1.17.5 declares MIT, but its README says python-stdnum (LGPL) provided "many of the checksum algorithm sources", and its files link there. `CLAUDE.md` allows MIT, Apache-2.0, BSD, ISC and the like only. Nothing imports it yet, so it goes. `jsvat` 2.5.4 (MIT, no dependencies) checks form and check digit of the VAT numbers of the EU, the United Kingdom, Norway and Switzerland.

## The work of the first attempt

It passed its tests and stands in `autobuild/failed/TWS11S01c.patch` (`git apply`): put it back and add what is new here, Portugal, Ireland and the text of the decision line. The plan's check was wrong, not the work.

## Outcome

1. **The swap.** `stdnum` leaves `pnpm-workspace.yaml` (catalog), `tools/checks/pins.mjs`, `packages/knowledge/package.json`, `pnpm-lock.yaml` and `packages/knowledge/test/imports.test.ts` (its subpaths and cases with it); `jsvat` comes in: catalog `2.5.4`, `allowedMajor` `'2'`, `catalog:`, `ALLOWED_PACKAGES`, no subpath. `pnpm-lock.yaml` by `pnpm install`; no other version changes. `stdnum` becomes a case that the import rule refuses.
2. **New pure `packages/knowledge/src/profile/personal-number.ts`**:
   ```ts
   /** True when the text, blanks and separators apart, is a personal number of that country (ISO code) by form, date and check digit. */
   export function personalNumber(text: string, country: 'SE' | 'DK' | 'NO' | 'FI'): boolean;
   /** True when a VAT number that is right (with prefix, compact) can be a natural person's. */
   export function personalVatNumber(vat: string): boolean;
   ```
   - `SE`: 10 or 12 digits, `-` or `+`; month 01 to 12, day 01 to 31 or 61 to 91 (coordination number), Luhn over the ten digits. A company's number has a third digit of at least 2, so it is none.
   - `DK`: a CPR number: 10 digits with a date. Numbers since 2007 need not satisfy modulus 11, so form and date decide and the check digit does not.
   - `NO`: 11 digits, date (day + 40 for a D number), both modulus 11 check digits.
   - `FI`: `ddmmyy`, a century sign (the letters added in 2023 too), three digits, the check character.
   - `personalVatNumber`: Sweden: `SE` + ten digits + `01` whose ten digits are `personalNumber`. Spain: a number that starts with a digit or `K`, `L`, `M`, `X`, `Y`, `Z`. Czechia: 9 or 10 digits. Bulgaria: 10 digits. Latvia: first digit 0 to 3. Portugal: first digit 1, 2 or 3, or first two digits 45. Ireland: a second letter `A` after the check letter. For these two the rule is settled on the careful side: a value too many left out is better than a person's number shown. The other countries cannot be told apart by form and answer `false`; say so in the header, by name where it matters (Croatia, Italy).
   Written from the public rules of the authorities, never from `stdnum` or python-stdnum: do not open their sources. State in the header where each rule is published. Input over 40 characters is `false`; linear.
3. **`docs/DECISIONS.md`**: one line after the line of TWS11S01a: `stdnum` replaced by `jsvat` and why, what is lost (register numbers of countries whose register number is not the VAT number: left out rather than guessed). The line also says: npm marks `jsvat` as unmaintained (builder rule 14 wants a maintained package); it is kept, pinned to 2.5.4, because it is finished arithmetic without dependencies, network or files, public for years, and the one maintained package with the same interface, `vat-validation` 3.0.0, is a fork first published in March 2026 by one publisher; the interface is the same, so the change is one import. The older line stays.

## Read

- `autobuild/steps/TWS11-common.md`; `packages/knowledge/test/imports.test.ts`; the lines with `stdnum` in the files of 1

## Owns

- the files of 1 to 3, and `packages/knowledge/test/profile/personal-number.test.ts`

## Do not change

- `found.ts`, `index.ts`, `text.ts`, `html.ts`

## Done when

- `pnpm test packages/knowledge` passes, with at least 40 cases for the two functions: right and wrong check digit, impossible date, coordination and D numbers, company numbers of the four countries that must be `false`, each country of `personalVatNumber`, 200,000 digits. All numbers made up by a small generator in the test; none of a real person or company
- typecheck, lint and check pass (`node tools/verify.mjs --only …`); the full `pnpm verify` is not yours (common file)

## For the reviewer

A personal number that gets through; a company's number refused; a changed version of another package in the lock file; anything taken from `stdnum`.
