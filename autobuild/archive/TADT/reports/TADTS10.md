STATUS: DONE

TADTS10 · Daily figures

Verify: exit 0 in 1119 s

Built: `src/figures.ts` (`readFigures`); lines in `src/index.ts`, `src/notes.ts` and `test/open.ts`; 17 fixtures; `test/figures.test.ts`; five lines in `docs/DECISIONS.md`, one in `docs/HUMAN_TODO.md`. Outside "Owns": `src/paging.ts`, where `readRows` now also gives back `pageInfo`, so that `readFigures` can check the page number and the counts without reading the answer twice.

## Done when

1. Fixture check of the plan (check 3, run as written): exit 0. Checks 1 (contract hash), 2 (package tests) and 4 (behaviour script): exit 0. Checks 5 and 6 read this report, so they were not run as written; the parts of check 6 that do not need the report hold (run successful, 1,462 test files, `figures.test.ts` passed, started after the last change in the package).
2. Fixtures in `test/fixtures/readFigures/`: `build-` and `answer-` for `account`, `campaigns`, `ad-groups` and `ads`; `answer-two-pages-1` and `-2`; `answer-none`; `error-` `no-spend`, `cut`, `twice`, `other-page`, `fewer-rows`, `permission`. The three builds below the account level pin `campaign_status`, `adgroup_status` and `ad_status` with `IN` and `'["STATUS_ALL"]'`.
3. Tests in `test/figures.test.ts`:
   - four decimals rounded up, and a currency without decimals: describe `spending`, also in `answer-ad-groups` and `answer-campaigns`;
   - a `spend` that is missing, `-`, negative or unreadable is an error of the whole answer: describe `spending`;
   - `-` in each other metric is 0: describe `the other metrics`;
   - the header of a cut answer, on all four levels: describe `an answer that is not whole`;
   - 30 days accepted, 31 refused: describe `the days`;
   - 2,003 rows walked over three pages, each once: describe `the pages`.
4. Commands:
   - `pnpm --filter @erp/ads-wire-tiktok typecheck`: exit 0.
   - `pnpm exec biome check --write packages/ads-wire-tiktok`: it formatted new files only; `--only lint` afterwards: exit 0.
   - `pnpm test packages/ads-wire-tiktok`: 34 files, 1,578 tests passed.
   - `node tools/verify.mjs --only lint`, `--only check`, `--only typecheck`: exit 0 each.
   - Full verify, one run: `VERIFY-END exit 0 in 1119 s`; 1,436 test files passed and 26 skipped, 52,319 tests passed, 46 skipped, 0 failed.
5. The headings are below.

Metrics, compared with doc 1751443967255553: `spend` "Sum of your total ad spend"; `billed_cost` the same "excluding ad credit or coupons used"; `clicks` "Clicks (destination)"; `onsite_form` "Form submissions (TikTok)"; `form` "Form submissions (website)"; `total_complete_payment_rate` "Purchase value (website)".

Not confirmed:
- Whether the account level holds removed objects and Promote campaigns. The page says "data of all Auction Ads and Reservation Ads under the advertiser account will be returned" and names no default filter for this level.
- Whether `total_number` counts exactly the rows given. TikTok's FAQ says that rows without data are filtered out; if that happens after counting, answers would be refused here although nothing is missing.
- Whether the figures of stopped ads always come. The FAQ (doc 1738864850353154) says "we will only return the data for active ads" when an account stopped spending in the period.
- Whether one person who sends a form on TikTok and one on the website counts in both metrics. If so, `leads` counts that person twice.
- Amounts in a currency without decimals, spending with more than two decimals, and `total_page` of an empty list: the pages show no example.
- The same points stand in `WIRE_NOTES`, in the fixtures and in the TADT-5 line of `docs/HUMAN_TODO.md`, except the two about decimals beyond the second and the empty list, which stand in the fixtures only.

For the chain session:
- Spending that the wire cannot see, without an error: the levels campaign, ad group and ad leave out Promote campaigns (made in the TikTok app) and Branded Mission ads; no level has the GMV Max campaigns of a TikTok shop. For the limit of a connected account the guard should count with the account level, and even that lacks GMV Max.
- TikTok sorts nothing by default. The wire checks each page alone. If an id and day comes on two pages of one walk, the list moved between them and another row may be missing: the caller should then read the range again.
- An account with 20,000 ads or more gives `x_tt_ads_throttle` on every read, and repeating does not help. The contract's input has no filter by campaign, and TikTok offers only that way out in a synchronous report.
- TikTok's best practices advise against `STATUS_ALL` and warn that large reports time out. A range of fewer days is the only means the input has.
- TikTok corrects a day on the next one, after 08:00 UTC. The 48 `settleHours` of the design cover it.

Rule 14: no search was made and nothing was copied; all of it is specific to TikTok's API. `THIRD_PARTY.md` is unchanged.

Deviations (reasons in `docs/DECISIONS.md`):
- An answer with fewer rows than `total_number` and `page_size` say, or without these numbers, is an error; the brief does not name this.
- A negative or otherwise unreadable count or value is an error too; the brief says only what `-` and missing mean. `null` counts as missing.
- `valueMinor` is rounded down; the brief names no direction.
- `service_type: 'AUCTION'` is sent, as the research document has it; it is TikTok's default.
- For the account level, an id other than the account asked for is an error.
- In the two-page fixtures `page_size` is 2, to keep the files short; the request always asks for 1,000.

Skipped: the live check `node tools/ads/live-tiktok.mjs` (built by TADT2, needs a TikTok account): `docs/HUMAN_TODO.md`, TADT-5.
