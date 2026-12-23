STATUS: DONE

TADTS07 · Create an ad group; targets

Verify: exit 0 in 1079 s

Built: `src/create-ad-group.ts`, `src/find-targets.ts`; `targetingFields` and `PLACEMENTS` in `src/targeting.ts`, `bidFields` in `src/bid.ts`; lines in `src/index.ts`, `src/notes.ts`, `test/open.ts`; 15 fixtures of `createAdGroup`, 9 of `findTargets`; `test/{create-ad-group,targeting,find-targets}.test.ts`; eight lines in `docs/DECISIONS.md`, three in `docs/HUMAN_TODO.md`. `src/vendor/words.json` needed no change: the 41 languages are there since TADTS06.

## Done when

1. Fixture check of the plan (check 3 of `autobuild/plan.json`, run as written): exit 0. Checks 1 (contract hash), 2 (package tests) and 4 (behaviour script): exit 0. `createAdGroup` has 8 build, 3 answer and 4 error fixtures, `findTargets` 3, 4 and 2, each with page and day; both have a `WIRE_NOTES` entry and are out of `test/open.ts`.
2. Build fixtures: `build-leads`, `build-landing-page-views`, `build-clicks-price`, `build-cost-target` (names the guide 1843324592169986), `build-manual-no-age`, `build-25-and-older`, `build-restricted`, and `build-manual-ages`.
3. Ages: `targeting.test.ts`, "from 13 to 100 are sent exactly or refused": every pair of years from 13 to 100, each also left out; 25 are allowed, the rest is `age_range`. The refusals named in the brief stand in the table of `create-ad-group.test.ts` ("no member of the input is lost"), in "needs the account, a name TikTok takes and a clock", and for the search in `find-targets.test.ts`.
4. Answers: "is unknown with %s" has one case each for another status, schedule type, end, bid type, price of a click and cost of a result (12 cases in all); "is unknown without the id" has eight.
5. Each member: the same table is typed by `keyof CreateAdGroupInput`, so a new member does not compile without its lines. Each row names every body field that changes, or the refusal. Changing nothing: a `marker` that also stands in the name, 18 as the lowest age (TikTok's default), and `sales` in place of `visits` (see Deviations). Every `campaignKind` but `feed` is refused.
6. Commands:
   - `pnpm --filter @erp/ads-wire-tiktok typecheck`: exit 0.
   - `pnpm exec biome check --write packages/ads-wire-tiktok`: "Checked 181 files", it formatted two of the new files; `--only lint` afterwards: exit 0.
   - `pnpm test packages/ads-wire-tiktok`: 30 files, 1,228 tests passed.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - Full verify, one run: `VERIFY-END exit 0 in 1079 s`; 1,432 test files passed, 26 skipped; 51,969 tests passed, 46 skipped, 0 failed. It started after the last change in the package (tested on its JSON), and the three new test files passed in it.
7. The headings are below. Checks 5 and 6 of the plan read this report, so they could not be run as written before it.

Not confirmed:
- createAdGroup: whether a restricted category may have the automatic mode on this path; doc 1739381236849665 forbids it, but is written for the older paths (`build-restricted`). `MANUAL` with all adults and every gender is sent.
- createAdGroup: whether a repeated `request_id` is answered with 40050, and for how long TikTok remembers it (`error-repeated`).
- findTargets: what a search that finds nothing answers (`answer-no-places`, `answer-no-interests`).
- All stand in `WIRE_NOTES` and as three TADT-5 lines in `docs/HUMAN_TODO.md`.

For the chain session:
- `maxClickMinor` is "the most for one click" in the contract, but TikTok's `bid_price` is a target for the average: a single click can cost more. Only the daily budget is a real limit. Whoever shows this number to a customer must not call it a maximum for TikTok.
- `sales` on TikTok is optimised and billed for loaded landing pages, because the contract has no field for a pixel.
- The categories go to TikTok with the campaign only. An ad group created without the campaign's categories would get the automatic mode, and the wire cannot see it: the caller must give both the same list. The same holds for goal and bid, which TikTok wants equal in all ad groups of a campaign.

Rule 14: no search was made and nothing was copied: all of it is specific to TikTok's API. `THIRD_PARTY.md` is unchanged.

Deviations (reasons in `docs/DECISIONS.md`):
- The fixtures were written from TikTok's pages, but after the first version of the code, not before it. Their `request_id` values were computed separately (Python). No fixture was changed to fit the code.
- Interests and audiences are sent with `smart_interest_behavior_enabled: false` and `smart_audience_enabled: false`, which the brief does not name: switched on, they let TikTok show the ads to people outside the list.
- Another `targeting_optimization_mode` in the answer is `unknown` too.
- A price returned as 0 that was not sent is no difference.
- The label of a place also names the places it lies in; without them all Springfields look alike.
- `country` is not used for interests: the path has no field for it.

Skipped: the live check `node tools/ads/live-tiktok.mjs` (built by TADT2, needs a TikTok account): `docs/HUMAN_TODO.md`, TADT-5.
