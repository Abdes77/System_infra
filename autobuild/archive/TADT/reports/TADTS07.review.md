No changes needed.

TADTS07 · review. The only file changed is `autobuild/FABLE_OWED.md` (the owed line). No code, test or fixture was touched. The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) and copied nothing from elsewhere.

## Each input member: what if TikTok ignores it

- `status`: always sent; money. Returned with another value, the answer is `unknown`.
- `startDay`, `endDay`: always sent with `SCHEDULE_START_END`; money. A missing or impossible end is `day_invalid`. Another type or end in the answer is `unknown`.
- `bid`: sent as `bid_price` (`CLICK`) or `conversion_bid_price` (otherwise), as the pages have it; money. Every other combination is refused, another amount in the answer is `unknown`.
- `dailyMinor`: TikTok would ignore it with a campaign budget; refused unless null.
- Ages, gender, interests, audiences: money and advertising rules. TikTok ignores them in the automatic mode, so they are sent only in `MANUAL`; 18+ and 25+ go to `spc_audience_age`, which the automatic mode obeys (doc 1847839827327106). Another mode in the answer is `unknown`.
- Places and languages: both modes obey them. Radius, excluded places and languages without a code are refused.
- `categories`: always `MANUAL`, five adult groups, `GENDER_UNLIMITED`, nothing personal, no zip codes: meets the table of doc 1739381236849665.
- `campaignId`, `name`, `requestId`: required fields. `goal`: sent, `calls` refused. `marker`, `campaignKind`: the two named exceptions.

The builder's deviation `smart_interest_behavior_enabled: false` and `smart_audience_enabled: false` is right: switched on, TikTok delivers "outside the designated Interest & Behaviors or Audience settings" (doc 1783164662979586). The page's own example sends both fields in `MANUAL`.

## Checked

- TikTok's pages, fetched again today: 1843314887930946, 1843324592169986, 1739381236849665, 1847839827327106, 1761236883355649, 1796638342793218, 1745292444424193, 1783164662979586, 1737174886619138, 1788755983247362 (the same bytes as the copies in `.tmp/tadt`) and 1737172488964097 (return codes).
- All 24 fixtures against the pages: field names, types, constants, nesting, and codes 40050 and 40001. What the pages leave open is marked `confirmed: false`. The eight `request_id` values were computed again in Python: equal.
- The 41 language codes against the enumeration.
- The tests, by 15 single faults put into a copy outside the repository (each answer check removed, restricted category made automatic, 18 to 54 taken for 25+, each switch left out, disabled places listed, country not sent, and others): each made at least one test fail.

## Noted, not changed

- **The returned `targeting_spec` is not compared.** The brief lists the fields that decide over success, and these are not among them. If TikTok returned another age, gender, place or smart switch than was sent, the answer would still be a success. No page says that this happens in the right mode. A live check (TADT2) should compare them once.
- `findTargets` does not use `country` for an interest, and the keyword is taken for English: the path has no field for a country, and the input has none for a language. Both stand in `WIRE_NOTES`.
- `parse` builds the body again. If its `ctx.now` is after the end of the run, an ad group that was made is answered as `unknown`: the safe side.
- In `error-another-price.json` the answer names the language `en` although none was asked. It does not affect what the fixture proves.

## Commands

- `pnpm test packages/ads-wire-tiktok`: 30 files, 1,228 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. They ran after the line in `autobuild/FABLE_OWED.md` was added.
- The full `pnpm verify` was not run, as the brief says for the reviewer.
