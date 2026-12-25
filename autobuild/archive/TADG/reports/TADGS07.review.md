# TADGS07 · Creating a campaign: review

No code or test needed a change. One gap in the notes, repaired in `docs/DECISIONS.md`.

## Found

1. **Minor, a limit that is wider than it reads, without a note.** With only a highest age ("up to 44"), people whose age Google does not know stay in.
   That is what Q41.613 and the fixture `build-age-to` say, so the code is right. The builder's list for `WIRE_NOTES` names this for a lowest age of 18 only.
   Added: one `TADGS07 (review)` line in `docs/DECISIONS.md`. **The step that writes `WIRE_NOTES` must name both cases.**

## The points of the brief

- **Runs at once, no end, worldwide, shared budget, pay per conversion: none found.** `PAUSED`, `endDateTime`, `explicitlyShared: false` and `PRESENCE` are constants or
  checked values that no input changes. No positive place: refused. A day that does not exist, or a start after the end: `TypeError`. `upgradedTargeting: false` is in every
  Demand Gen request. `paymentMode` is never sent; Google's definition allows pay per conversion on Display campaigns with a `FIXED_CPA` budget only.
- **Amounts.** Read through for 0, 2 and 3 digits: daily amount, most for one click, target cost; whole-number arithmetic, right in all. `maxClickMinor` is sent with `max_clicks` and
  refused with any other strategy. `targetMinor` without `target_cost` is refused too (the builder's addition; it keeps a limit from being lost).
- **Dropped limits.** Refused: a radius off search or excluded, all targets, ages off Google's steps, unknown languages, excluded words on Demand Gen. Left out or
  wider than asked, each now with a note: languages on search; languages of Performance Max on Google Search; ages and gender of Demand Gen (TADGS08 must send them); unknown ages, see 1.
- **What Google makes by itself.** Opened Google's page "asset automation settings" (last updated 2026-12-02) and the v26 definition. The six types the page lists for Performance Max and
  the two for search are all sent as `OPTED_OUT`, and AI Max is off. For Demand Gen the page has no campaign type; its types are on the ad, so TADGS09 must switch them off.
  Still open, as the fixtures say: whether Google takes `AUTOMATED_VIDEO_CRAWL` and `GENERATE_IMAGE_EXTRACTION` as opted out at creation. If not, no campaign is made.

## Also checked

- The operation order, bid fields, criteria, refusal codes and their order against the fixtures, section 6 of the research and the spec. No difference beyond those the brief decides.
- `languages.json` against Google's table by script: all 51 languages have Google's number. The 12 added codes (`he`, `fil`, `nb`, `nn`, Chinese regions and scripts) point to the right ones.
- The answer: a missing, foreign or swapped resource name gives class `unknown`. Error texts quote no input value.
- Tests: fixtures are compared whole; the 500 generated inputs decide by a second rule set what must be refused; nothing skipped or weakened. No frozen contract file and no fixture
  changed; no copied third-party file.
- For TADGS10: `bidOf` gives an empty object when there is no amount (`{ targetSpend: {} }`); `setBid` must leave it out and send the mask alone, as its fixtures do.

Order of reading: the builder's report was printed together with the brief, so I had seen it before I judged the code. The findings above come from the code, the fixtures and Google's pages.

## Commands

- `pnpm test packages/ads-wire-google`: 19 files, 1453 tests passed.
- `node tools/verify.mjs --only typecheck` (from the cache, no code changed), `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify` not run, as the brief says.
