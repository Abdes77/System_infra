TADTS06 · review: two minor problems found and repaired

## Found and changed

1. **Minor (spending): a budget that raises itself could pass as success.** `createCampaign` recognised it only by `budget_auto_adjust_strategy`. The example answer on TikTok's page leaves that field out, and whether the real answer has it is not confirmed. The page says that `current_budget` comes only with `AUTO_BUDGET_INCREASE` and `scale_budget_setting` with `SCALE_BUDGET`, so either one proves such a budget. An answer with one of them and no strategy was a success; it is now `unknown` (`answer_differs`). `sameAsSent` takes `null` in a field that was not sent as "none", so `null` in these two is no false alarm; `null` in a field that was sent still differs. Tests: two answers, one success with both fields `null`, two cases of `sameAsSent`. One line in `docs/DECISIONS.md`.
2. **Minor: signs such as `㈱` and `㍿` counted 1, not 2.** They stand in Japanese firm names, and the step's own rule counts wide forms as 2. The block U+3200 to U+33FF now counts 2. It matters only for a name close to 512. Two test rows.

Changed files: `packages/ads-wire-tiktok/src/{answer,create-campaign,names}.ts`, `packages/ads-wire-tiktok/test/{create-campaign,names}.test.ts`, `docs/DECISIONS.md`, and the owed line in `autobuild/FABLE_OWED.md`. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by this review. No test was loosened. Nothing was copied from elsewhere.

## Noted, not changed

- `parse` builds the body again, so it checks the days again with `ctx.now`. If the server gives `parse` a later `now` than `build`, and the end day ran out in between, a campaign that was made is answered as `unknown`. That is the safe side: it costs a read-back.
- Where 23:59:59 comes twice, the run ends an hour early (Santiago, Cairo, Beirut, Nuuk, Scoresbysund in 2027). This follows the brief.
- The package changed after the builder's full verify, so `.tmp/tadt/verify-TADTS06.json` is older than the last change. The brief exempts the reviewer from the full run.

## Checked without another finding

- TikTok's pages, fetched again today: 1843312852800706, 1843314887930946, 1737586324313089, 1745292444424193, 1737174886619138, 1737585839634433, 1739381246298114 (the same bytes as the builder's copies) and 1737172488964097 (return codes).
- The 11 fixtures were read against the pages: field names, types, constants, and codes 40050 and 40118. The fields are on the page and what is not settled is marked `confirmed: false`.
- Status, budget, end: every path of `bodyOf` sends `DISABLE`, the exact amount, the dynamic daily mode and `UNSET`; any status but `paused` is refused.
- Days, by a throwaway script: 421 zones, every day from December 2026 to the end of February 2028. Start and end always lie on their day, the second before the start never does, and the end is always before the next day's start. Only the five double hours named above leave a gap, always on the early side.
- `request_id`: first 8 bytes of SHA-256, top bit cleared, 0 becomes 1, compared in the tests with `node:crypto`; 10,000 ids without a repeat.
- Languages: the 41 codes in `words.json` are exactly those of the enumeration.
- Refusals of bid, targeting, ages, categories, names and marker against Q41.910; each has a test that checks code and field.

## Commands (after the changes)

- `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`: no errors.
- `pnpm test packages/ads-wire-tiktok`: 27 files, 1,101 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says for the reviewer.
