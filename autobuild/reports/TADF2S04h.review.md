# TADF2S04h: independent review

Reviewed: `git diff 0e1a005f f8217ae3`. The step does what the brief settles. One small gap and one missing test were found and repaired. No frozen contract file was changed by the step or by this review.

## Found and repaired

| # | How serious | Problem | Repair |
| --- | --- | --- | --- |
| 1 | low | `fieldsSeen` in `packages/ads-wire-meta/src/page-fields.ts` let a reading with `appId: null` through: `idOf(null)` is null, so the comparison held. The same reading without `appId`, or with an empty one, was refused. Such a reading does not say whose fields it holds, so both writes must throw | It throws now; cases for null, a number and a word in `page-fields.test.ts`. The null case fails without the repair |
| 2 | low | No test held that `readPageFields` refuses an id of our app that is none. With the check taken out of `build`, all 2273 tests still passed | A test with four such ids: `build` throws, and `parse` answers `unreadable`, never "nothing" |

## The questions of the brief

- **An answer after which a field of another part is no longer sent:** none found among the answers Meta's pages describe. Two ways stay open, both settled outside this step: an answer with an entry of our app and one with the Page's id gives ours alone (first row of the table; no page describes such a mix), and two parts that write at the same moment (the lock TADI builds).
- **An ordinary Page that stays unclear for no reason:** none found. No app, other apps only (with fields or without), our own empty list and cursors without `next` are all known. The guide's sample for Pages is unclear, as settled, until TADF2-11 is answered. A Page with more apps than one answer holds, ours not among them, stays unclear; the brief wants that.
- **More counted as spent than Meta said, or a missing number as 0:** none found. Both amounts are rounded down, and a missing, empty, negative, broken or too large count is an error. Another account is `unreadable`; another currency is `bad_currency`.

## The builder's deviations

- Two entries with our app's id, one without its fields, are unclear. The table can be read as "known" there. The builder's reading is the safe one and is that of the twin; kept.
- A `currency` that is no three-letter code is `unreadable` instead of `bad_currency`; kept, both are errors and neither gives a number.

## Also checked

- Meta's pages, read again on 25 December 2026: the guide of Messenger shows an entry with `"id": "<APP_ID>"` and `subscribed_fields`, and the guide of Instagram says "Separate field names with commas". The report quotes both correctly. The reference of the edge gave no readable text to this review, so its quotes were not compared.
- 14 faults planted in the two new source files, one at a time: 12 were found by the wire's tests. One led to number 2. The last, `checkDigits` taken out of `readCounter`, changes no answer, because `fromMeta` and `unlessWrongCurrency` refuse the same cases.
- `write_without_read` is found by the wire's own test and by `checkSpeaker`, there at `subscribeLeads` alone.
- The text of TADF2-11 is word for word that of the brief. In `attacks.json`, `fields.json` and `raising.json` entries were only added. The changed tests are those the brief allows, and none was loosened.
- No DELETE and no second way to `subscribed_apps` in the wire; no secret, no copied file, nothing outside "Owns".

## Commands, after the last change

- `pnpm test packages/ads-wire-meta`: 34 files, 2277 passed
- `pnpm test packages/server/test/advertising/platforms/meta`: 14 files, 3443 passed
- `KAD14 meta: 31 of 31 operations complete (100 %)`, `KAD14 meta extras: 9 of 9 operations complete (100 %)`
- `tadf2-checks.mjs tests` with the eight files of the brief, `free`, `untouched`, `types`, `scope TADF2S04h`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run again. `TADF2-common.md`, section 3, asks a reviewer for it only after a change of code outside `P`, `PT` and `packages/ads-wire-meta`; both changed files are in that package. The builder's log ends `TADF2-EXIT 0` and is from before these two changes.
