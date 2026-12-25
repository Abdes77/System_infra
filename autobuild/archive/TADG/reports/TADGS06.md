STATUS: DONE

# TADGS06 · Structure, and finding by marker

## Done when

1. **The three folders of fixtures pass, with a case for each status and review value and for each stage and its end.**
   `pnpm test packages/ads-wire-google` → `Test Files 18 passed (18)`, `Tests 1274 passed (1274)`. In it all 78 fixtures: `listObjects` 39,
   `getObject` 18, `findByMarker` 21. `test/objects.test.ts` checks that the `listObjects` fixtures hold `active` and `paused` for every kind and
   every review value a kind can have (`removed` is in the other two folders). "a list in pages" has ten rows of kind, parent and stage, each run
   for `listObjects` and `findByMarker`: a full page of 500 (the cursor is its last id), a page of 499 and an empty one (next stage or null).
2. **`findByMarker` of kind `ad` finds an asset group's ad by `final_url_suffix`, also when the group's name holds another marker.**
   Fixture `findByMarker/answer-ad-asset_group.json`, and the unit test "finds the ad of an asset group by the suffix, whatever the name of the
   group holds" (also without an address, and not for the group's own marker). Same command.
3. **`getObject` finds a campaign by its number when budget or letter in the asked id are old, and gives the id as it is now.**
   Fixture `getObject/answer-campaign-new-budget.json`, and the unit test "finds a campaign by its number when budget and letter are old". Same command.
4. **`findByMarker` gives removed objects too; a marker in another form throws.**
   Unit tests "gives removed objects too, and never asks for a status" (every kind and stage) and "the marker …" (seven wrong forms, three kinds). Same command.
5. **`pnpm verify` ran to its end.** One run; no code or test changed after it, only this report was written.

Verify: exit 0 in 1485 s

- That run: `Test Files 1400 passed | 26 skipped (1426)`, `Tests 51712 passed | 46 skipped (51758)`. This step's tests skip nothing.
- The time is a little over the 1,000 to 1,400 s the brief calls normal. No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before verify, passed (9 tests).

## What was built

- `src/objects.ts`: the three operations. It passed 350 lines, so it is split: `src/objects/sources.ts` (what is asked per kind) and
  `src/objects/rows.ts` (how a row is read).
- `src/create/address.ts`: `joinAddress`.
- `test/objects.test.ts` and `test/address.test.ts`, 184 tests.

## Choices (in `docs/DECISIONS.md`)

- A page whose ids do not rise from the cursor on is an answer the wire cannot read. For ads this leans on Google's rule that one ad id may not be
  shared by several ad groups (page "API structure", Object IDs, read 2026-12-22). In an account that breaks the rule, the ad list would
  fail with an error when both rows are in one page. Split over two pages, the second row would be missed without an error. Campaigns are not affected.
- A budget amount of 0 is null, like a missing one.
- One row that cannot be read makes the whole page an error, not a shorter list.
- Keywords under an asset group: an empty list through the harmless read, no `TypeError`.
- `getObject` answers null for an excluded word, and an error when the row is of another id than the asked one.

Deviations:

- None from the fixtures or section 6. The queries read one field more than the fixtures for keywords, `ad_group_criterion.negative`, which
  `expectRequest` allows.
- As the brief says, a parent campaign with any letter but `P` reads only ad groups. If Google brings a new campaign kind with asset groups, its
  letter is `O` and a list under that campaign shows none of them; the list of the whole account does.

Fixture corrections: none.

## Existing code

No package was searched for: this is specific to Google Ads and our contract. Everything generic comes from the package's own helpers (`operation`,
`search`, `select`, `ids`, `read`, `money`, `cursor`). `google-ads-api` and `@google-ads/datamanager` were not opened. Nothing copied, no dependency added.
Google's v26 definition was read from the copy earlier steps left in `.tmp/tadg/`; one page of `developers.google.com` was fetched.

Skipped: none. The shapes no page confirms (removed objects come back, no `results` without rows) stay with the live check Q41.627 gives to a later step.
