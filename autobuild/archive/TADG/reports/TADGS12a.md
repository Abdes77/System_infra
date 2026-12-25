STATUS: DONE

# TADGS12a · Figures and search terms

## Done when

1. **The two folders of fixtures pass, with the row that has no cost.** `pnpm test packages/ads-wire-google` → `Test Files 25 passed (25)`, `Tests 2320 passed (2320)`.
   Every file of `readFigures` and `readSearchTerms` runs: `build*` through `expectRequest`, `answer*` and `error*` through `parse` with `toEqual`, and each
   request through `unknownNames` (empty) and `accountOf`. `error.json` of both folders is the row without `costMicros`: class `unknown`, no row given.
2. **300 generated pages (seeded).** Same command, `test/figures.test.ts`, "loses no row of 300 generated pages". It walks whole lists of the levels `ad_group` and
   `ad` by their cursors until at least 300 pages are read, with 0, 2 and 3 digits, many costs at or just under the half of a unit, and empty pages. It
   compares every row and the sum of `spendMinor` with a half-up rounding worked out in the test itself, and checks that no id comes in both stages.
   The two stages use the same numbers on purpose, so only the form of the id tells them apart.
3. **`pnpm verify` ran to its end.** One run. No code, test or document changed after it; only this report was written.

Verify: exit 0 in 1750 s

- That run: `Test Files 1493 passed | 26 skipped (1519)`, `Tests 57904 passed | 48 skipped (57952)`. This step's 83 tests skip nothing.
- The time is over the 1,000 to 1,400 s the brief calls normal (TADGS10 had 1545 s). No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before, passed (9 tests).

Further check: I broke the code on purpose in four places, one at a time, and put each back. Each made tests fail: a missing cost read as 0, the second stage left
out, the check for a repeated page token left out, and asset groups with the ids of ad groups.

## What was built

- `packages/ads-wire-google/src/figures.ts`: `readFigures`, `readSearchTerms`. Tests: `packages/ads-wire-google/test/figures.test.ts`.
- Not exported from `src/index.ts`; that is a later step, as for the operations before.
- For TADGS12b: `figures.ts` exports `CAMPAIGN_FIELDS` and `idOfCampaign(row)`, which leads need too.

Fixture corrections: none.

Existing code: nothing here is generic beyond what the package already has, and no request shape was left open by the fixtures and the research document. So nothing
was searched, no page was opened, nothing was copied and no dependency was added.

## Deviations:

- `read` returns a `WireAnswer`, as the brief's "From earlier reviews" says.
- The limit of 100 days holds for `readFigures` only. `readSearchTerms` refuses `from` after `to`, but takes a longer range: Q41.619 names no limit and its rows are not
  split by day.
- Three checks the brief does not name make the answer unreadable (class `unknown`): a figure of a day that was not asked for, a figure of another account at the level
  `account`, and a page token equal to the one that was sent.
- The lines that make a campaign's id repeat what is private in `src/objects/rows.ts`, which is not in "Owns". A step that owns both files can join them.

The choices are three lines in `docs/DECISIONS.md`.

## For `WIRE_NOTES`

- Ask `readFigures` for at most 31 days at a time until the live check. The wire takes 100, but Google has `queryError.DATE_RANGE_TOO_WIDE`, whose text names 31 days, and
  no page says where it applies.
- Search terms are never the whole spending: Google leaves out rare terms, and those of Performance Max are not in this report (C18).
- Keywords can add up to less than their ad group: Google lists only keywords with impressions.
- Google corrects earlier days (cost, conversions), so the caller has to read them again.

## Not proven here

- That Google gives Performance Max only under `asset_group`, and nothing of it under `ad_group` or `ad_group_ad`, is Google's documentation (research, `readFigures`). The
  tests show that the wire adds and drops nothing; they cannot show what a live account answers.

Skipped: none. This step has no live check of its own; the track makes no call to Google.
