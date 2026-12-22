STATUS: DONE

# TADGS07 · Creating a campaign

## Done when

1. **Every fixture of `createCampaign` passes; each refusal has a test in which the later ones apply too.**
   `pnpm test packages/ads-wire-google` → `Test Files 19 passed (19)`, `Tests 1453 passed (1453)`. All 60 fixtures of the folder run (35 build, 3 answer,
   22 error), each also through `unknownNames` and `accountOf`. The test "answers the first that fits, in the order of the brief" starts with an input in which
   every reason applies and takes away one at a time; `keyword_not_valid` is last. Two reasons cannot come this way: `gender_not_supported`
   (no input leads to it) and `max_clicks` on Performance Max (its own fixture and a unit test).
2. **A generated test over 500 inputs (seeded).** Same command, "createCampaign, 500 generated inputs". Whether an input must be refused is worked out a second time
   in the test, without the code. For every other input it checks what the item lists, that there is one bid strategy with the amount of the input,
   and that every place, excluded place, language, age, gender and excluded word is in the request (or is left out as listed under "For `WIRE_NOTES`").
3. **Amounts are right for USD, JPY and KWD.** Same command, "amounts" (daily amount, most for one click, target cost on search and on Demand Gen), the fixtures
   `build`, `build-yen`, `build-dinar`, and the generated test, which mixes the three.
4. **`pnpm verify` ran to its end.** One run; no code or test changed after it, only this report was written.

Verify: exit 0 in 1596 s

- That run: `Test Files 1401 passed | 26 skipped (1427)`, `Tests 51891 passed | 46 skipped (51937)`. This step's tests skip nothing.
- The time is over the 1,000 to 1,400 s the brief calls normal. No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before verify, passed (9 tests).

Further check: I broke the code on purpose in seven places, one at a time (`ENABLED`, shared budget, `upgradedTargeting: true`, one automatic setting missing,
the field of a bid refusal, an excluded radius let through, the age from which unknown ages are excluded). Each made tests fail; each was put back.

## What was built

- `src/create/campaign.ts` (`createCampaign`), `settings.ts`, `bid.ts`, `criteria.ts`, `src/vendor/languages.json`, `test/create-campaign.test.ts`.
- For TADGS08: `ageExclusions`, `genderExclusions`, `isKeyword`, and `accepted(value)`, which throws when a refusal comes to `build` after all.
- For TADGS10: `bidOf`. Its `fields` hold an empty object when there is no amount (`{ targetSpend: {} }`), as a new campaign needs. The `setBid` fixtures leave
  such an object out, so `setBid` must drop it and send the mask alone. A test here compares `bidOf` with those fixtures in that way.
  For the letter `O` it answers `bid_not_supported`; `setBid` answers its own `not_supported` before.

Deviations:

- From the brief, as its "From earlier reviews" says: interests are refused on Demand Gen too; a gender limit also excludes people of unknown gender; no
  `gender_not_supported`; `read` returns a `WireAnswer`.
- Added refusals the brief does not name: `targetMinor` with another strategy than `target_cost` (`bid_not_supported`, `bid.targetMinor`), because the
  limit would be lost without a word; a lowest age above the highest (`age_not_supported`).
- Added `TypeError`s: a bid amount that is not whole or below 1; an unknown strategy or gender; a radius with impossible coordinates or not above 0 km.
- A language is cut off part by part, not directly to its base, so that `zh-Hant-HK` is not taken as simplified Chinese.
- A limit that comes twice is sent once.
- The numbers in `languages.json` were taken from Google's table with a small script instead of typed by hand; the codes Google does not list
  (`he`, `fil`, `nb`, `nn`, the Chinese regions and scripts) were added by hand.

All but the last are lines in `docs/DECISIONS.md` (the earlier-review lines too, except the `WireAnswer`, which TADGS04b wrote).

Fixture corrections: none.

For `WIRE_NOTES` of `createCampaign`:

- Languages are left out on search without a refusal, also one Google does not know: Google matches by itself. On Performance Max a language does not hold on Google
  Search.
- Ages and gender of a Demand Gen campaign are checked here but sent with the ad group (TADGS08), so until that exists the campaign does not have them.
- A lowest age of 18 excludes nobody: people of unknown age stay in.
- Categories other than `political` change nothing in the request. For housing, employment and credit Google may answer
  `campaignError.HEC_AGREEMENT_REQUIRED`.
- `goal` and `requestId` are not sent: a repeat is found by the marker, not by Google.
- A radius under 1 km or over 800 km is refused by Google, not by the wire.

For the chain session: nothing. No page says that a kind cannot take `PRESENCE`, so no kind is refused for it.

## Not confirmed by Google's pages

Nothing was sent to Google. The shapes with `confirmed: false` in the fixtures stay open until a live check: `PRESENCE` on Performance Max and Demand Gen (OP5), the
age and gender exclusions on search (OP9), and two automatic settings at creation of a Performance Max campaign (OP4). The request is all or nothing, so if Google
refuses one of them, no campaign is made.

## Existing code

No package was searched for: the request is specific to Google Ads and our contract, and everything generic comes from the package's own helpers. The language numbers
are facts from Google's page `google-ads/api/data/codes-formats`, "Languages", read 2026-12-22 (51 languages). The seeded generator `mulberry32` in the
test is a copy from our own `packages/tax/test/calc-generate.ts`. `google-ads-api` and `@google-ads/datamanager` were not opened. No dependency added.

Skipped: none. The live check of the unconfirmed shapes stays with the later step to which Q41.627 gives it.
