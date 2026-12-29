# Review of TLFKS14a

Two faults in `src/fixed.ts` and one in the documents, all fixed. `src/money.ts` and the frozen files are unchanged.

## Found and changed

1. **Medium, fixed (older, from TLFKS13): `stopPage` could throw.** Its brief says "never throws". With an unknown
   country (`country` null, the page of an approach that is no longer known) the language `complaint` threw, because
   `fixed-texts.json` has a group of that name beside its languages. `fixedTexts('complaint')` gave empty groups.
2. **Low, fixed: the repair of the language tag was half done.** `fixedLanguageOf` read `sv-SE`, but `stopPage` without
   a known country, `callerText` and `fixedTexts` still gave English for it. The new `String(wanted)` also threw for
   an object without a prototype, which the old comparison did not, against the comment beside it.
   For 1 and 2 the file now reads a language in one place (`languageIn`): a code or a tag, anything else is English.
   Tests in `test/fixed-run.ts`. Before the change a script showed the throws and the English page; after it, none.
3. **Low, fixed: a claim no code holds yet.** `docs/BUILD_REPORT.md` said "No country is open", and
   `docs/ARCHITECTURE.md` that a country is closed until its approval is entered. `mayApproach` with the table that ships
   says yes for eight countries by e-mail and four by call; the approval is checked by TLFG. Both now say so.

One line added to `docs/DECISIONS.md` after the line of TLFKS14a.

## The small source edits

- **No letter that was held can go out through them.** `guard.ts`: the same two lists, now imported; no other line.
  `law.ts`: the same duties; the old and the new reading of a day agree on 7,854 written days in 17 years, days that
  do not exist included. `plan.ts`: 200 is still 200, and only gives a warning. `internal/duties.ts`: same members, same order.
- `fixedLanguageOf` still gives only a language of the country (or `en` for a country without one, which
  `finishLetter` refuses), so it changes which approved text is used, not whether one is. The pinned rule hashes hold.
- Beside tags, capitals (`SV`) and `no`/`nn` are read too. For Norway the answer was `nb` before as well.

## The documents joined with main

Against main b069e2035, `ARCHITECTURE`, `BUILD_REPORT`, `KPI_LOG`, `kpi.json`, `FINDINGS`, `DECISIONS` and `HUMAN_TODO`
have only added lines and none removed. Nothing was lost.

## The numbers against their proof

- `verify.log` and `verify.json`: exit 0, 3,613 s, 2,411 files and 101,186 tests passed, 34 and 63 skipped, 0 failed;
  45 files and 4,385 tests for the package and the KPI tool. All as reported. At the time of this review no file of the
  package was newer than the start of that run.
- KLF2: all seven counts stand in the log four times (two tables, node and happy-dom). KLF-same: 340 lines, 27 functions.
- KLF1: same counts in all three rows. The report says 9.0 s and `kpi.json` 7.0 s: the last row is a later run.
- `e2e.log`: 196 passed, exit 0, 1,952 s.
- Not provable any more: the figures of the first full run of TLFKS14 in `FINDINGS.md` (its log is gone).

## Do the histories find faults

15 faults were planted in a scratch copy of `money.ts`, 10,000 histories each. Ten were found. Of the other five:

- One changes nothing (a closed row counts 0 either way).
- Three only make lead finding or advertising get too little, or concern a month without a row: `booked` not taken off what is open, a
  paid month without a row left out of the open sum, and the same month left out of `claimedMinor`. The report names the second only.
- One keeps only the granted amount for lead finding, not the planned one. No money was spent twice.

By reading, `money-properties` compares both sums of `guardView` with its own definition; the five were not run against it.
KLF1 therefore proves "nothing spent twice", not that `guardView` is right in every figure.

## Commands

- Run after the changes: `gate.mjs` with all 44 test files of the package: ok. `vitest run packages/finder
  tools/kpi/test/finder-money.test.ts`: 45 files, 4,393 tests passed. `node tools/verify.mjs --only typecheck`,
  `lint`, `check`: exit 0. `kpi-log.mjs KLF1` and `KLF2`: exit 0. `docs/HUMAN_TODO.md` holds 39-1.
- **Not run: the full `pnpm verify`, `pnpm test:e2e` and `finder-money.mjs`.** `fixed.ts` changed after the full run, so
  `.tmp/tlfk/verify.*` proves the state before this review. No app or package imports `@erp/finder`, and the money
  model does not use `fixed.ts`. The full run after the last merge of main has to cover this change.

No frozen contract file was changed. Nothing was copied, no dependency added, no secret found.
