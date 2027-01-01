No changes needed.

# Review of TADGS12a · Figures and search terms

No defect was found, so no code, test, fixture or document was changed.

## The points the brief names

- **Is spending left out?** No. The only condition of every query is the range of days: no status, no kind, no `LIMIT`. `ad_group` and `ad` go on to `asset_group`, also
  when the first stage had no rows. A kind of campaign we never make is counted with the letter `O`, and a campaign without a budget with `0`.
- **Is it counted twice between the two stages?** Not by the wire. Each stage reads one resource, and the ids differ in form (`222` and `g222`, `222~444` and `g333~ad`), so
  equal numbers do not collide. That Google gives nothing of Performance Max under `ad_group` and `ad_group_ad` rests on the research document; no test here can prove it.
- **Is a missing cost read as 0?** No. Missing, null, empty, no number, negative, a fraction or too large: the whole answer is class `unknown`, in both operations. The same
  holds when `metrics` itself is missing. Only impressions, clicks, conversions and value become 0 when they are absent.
- **Is it rounded the wrong way?** No. Half up for each row in whole-number arithmetic, with the digits of the account's currency. The tests check the values on both sides of
  the half for 0, 2 and 3 digits, and the 300 pages compare with a rounding worked out in the test itself.
- **Does a page that ends a stage lose rows?** No. Its rows are given together with the cursor of the next stage, which starts with an empty token.
- **Are removed objects in?** Yes, because there is no condition on a status (`answer-campaign-removed.json`, and the test that the days are the only condition).
- **Are the days those of the account's zone?** Yes. The days go to Google and come back as they are; nothing is converted. Both ends count.

## What else was checked

- The code against every fixture of the two folders, Q41.605, Q41.606, Q41.618, Q41.619, OP20, C18 and the types in `src/wire.ts`: no difference.
- Google's page token stands only in `pageToken`. A cursor of another list is refused. No error message quotes a value.
- The three checks the builder added (a day not asked for, another account, the same page token again) end in class `unknown`, so they cannot hide spending. They are in
  `docs/DECISIONS.md`. That the 100 days hold for `readFigures` only agrees with Q41.619.
- Tests: I broke `figures.ts` on purpose in eight places, one at a time, and restored it each time (compared byte for byte at the end). Each made tests fail: rows dropped on
  the last page, a condition on the status, a half rounded down, digits fixed at 2, the old token taken into the next stage, a missing cost read as 0, the last day left out,
  101 days allowed.
- Fixtures: none was changed by the step. For those with `confirmed: false` I read Google's definition document v26 only. It has the text about 31 days as the fixture
  quotes it, and says that `next_page_token` "is not returned for the last page". It does not settle the open points of section 7 (no `results` in an answer without
  rows, 100 days in one query, the JSON and status of errors); they stay for the live check.
- Scope: only the owned files, `docs/DECISIONS.md` and the builder's report, besides the orchestrator's `autobuild/state.json`. Nothing was copied, so `THIRD_PARTY.md` needs
  no row. No frozen contract file changed.

## Notes for later steps (low, nothing to change here)

- **Long search terms can pass the 8 MiB limit.** Google fixes the page at 10,000 rows. My estimate with invented rows and indented JSON: `readFigures` stays at 5.1 to 6.6 MB, but
  `readSearchTerms` reaches 7.7 MB with terms of 50 characters on average and passes the limit of 8,388,608 bytes at about 80. How Google really spaces its JSON is not
  known here. The gate then refuses the answer, so nothing is miscounted, but that page cannot be read. Real terms are mostly shorter. For `WIRE_NOTES`: ask for fewer days.
- `idOfCampaign` stands in `src/figures.ts` and, private, in `src/objects/rows.ts`. The logic is the same today. This step does not own `rows.ts`, so I left it; a step
  that owns both should keep one.

## Commands

- `pnpm test packages/ads-wire-google`: 25 files, 2320 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says. The builder's log `.tmp/TADGS12a.log` ends with `exit 0 in 1750 s`, as the report states.
