STATUS: DONE

TADTS06 · Create a campaign, stopped; names, repeats, days and zones

Verify: exit 0 in 1107 s

Built (attempt 1): `src/{create-campaign,request-id,names,targeting,bid}.ts`, additions to `src/days.ts` and `src/answer.ts` (`sameAsSent`), lines in `src/index.ts`, `src/notes.ts`, `src/vendor/words.json` and `test/open.ts`; 11 fixtures; `test/{create-campaign,names,request-id}.test.ts` and additions to the day tests; eight lines in `docs/DECISIONS.md`, three in `docs/HUMAN_TODO.md`.

Attempt 2 changed no file of the package. It added this report and one line in `autobuild/FINDINGS.md`. The code, tests and fixtures were read against the brief and nothing had to be changed; of TikTok's pages only the main rows of doc 1843312852800706 were looked at again.

## What failed in attempt 1

The gate's timing condition, not a test. `src/bid.ts` was edited at 07:15:32, right before the full verify, so its typecheck phase missed turbo's cache and wrote `packages/ads-wire-tiktok/.turbo/turbo-typecheck.log` at 07:15:34.836. Vitest had started at 07:15:34.581, and the gate counts that log as a file of the package. This time `node tools/verify.mjs --only typecheck` ran first: the full verify then has a cache hit, which leaves the file alone. The last change in the package is still 07:15:34.836; the counted run started at 07:53:50.595.

## Full verify runs

| Run | Result |
| --- | --- |
| attempt 1 | exit 0 in 1044 s, refused by the gate for the reason above |
| attempt 2, first | exit 1 in 1068 s, one test outside this package |
| attempt 2, second | exit 0 in 1107 s: 1,429 test files passed, 26 skipped; 51,838 tests passed, 46 skipped, 0 failed |

The red test: `packages/db/test/feed-roles.test.ts`, "feed.expire() as erp_client keeps today and the 13 days before, empties the two slots ahead, and changes nothing when called again", "canceling statement due to lock timeout" (line 375). Red in one of the three runs; it passes alone (10 of 10, twice). The same file had a lock timeout under T15VS08 in `docs/DECISIONS.md`. Recorded as TADT-TADTS06-1 in `autobuild/FINDINGS.md`; the test was not changed.

## Done when

1. Fixture check of the plan (check 3 of `autobuild/plan.json`, run as written): exit 0. Checks 1 (contract hash), 2 (package tests) and 4 (behaviour script): exit 0. Fixtures: 4 build, 2 answer, 5 error; `WIRE_NOTES.createCampaign` is there; `createCampaign` is out of `test/open.ts`.
2. A build fixture per goal (`build-leads`, `build-visits`, `build-sales`) and one with restricted categories (`build-restricted`). Refusals are in `create-campaign.test.ts` ("a campaign TikTok cannot make is refused", "the bid", "the targeting"), `names.test.ts` and `days-run.ts`; `marker_missing` ("for its name") and an end before the start ("for its days") among them.
3. Another status, budget, budget mode or adjust strategy is `unknown`: one case each in "the answer", "is unknown with %s"; without an id: "is unknown without the id".
4. Days: New York, Los Angeles, Phoenix, `Etc/GMT+5`, Berlin and Santiago around both clock changes of 2027, plus the Azores and Nuuk for midnights and ends that come twice or never. `days.test.ts` (happy-dom) and `days.node.test.ts` (node): 79 tests passed in each.
5. Same `requestId`, same body: "is the same for the same requestId and has another request_id for another". 10,000 made-up ids give 10,000 numbers: `request-id.test.ts`.
6. Commands:
   - `pnpm --filter @erp/ads-wire-tiktok typecheck`: exit 0.
   - `pnpm exec biome check packages/ads-wire-tiktok`: "Checked 152 files. No fixes applied."
   - `pnpm test packages/ads-wire-tiktok`: 27 files, 1,097 tests passed.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - Full verify: `VERIFY-END exit 0 in 1107 s`. The conditions of check 6 on its JSON (start time, success, 1,455 files, the five test files passed) were tested before this report was written and hold.
7. The headings are below. Checks 5 and 6 of the plan read this report, so they could not be run as written before it.

Not confirmed:
- createCampaign: whether a repeated `request_id` is answered with 40050, whether only the first campaign exists then, and for how long TikTok remembers the number (`error-repeated`).
- createCampaign: whether `budget_auto_adjust_strategy: 'UNSET'` is accepted from an account not approved for the raising budget, and whether the answer returns the field (`build-leads`).
- createCampaign: what TikTok does with `special_industries` for an advertiser outside the US and Canada (`build-restricted`), and which smallest daily budget holds (50 or 20 US dollars).
- All stand in `WIRE_NOTES` and as three TADT-5 lines in `docs/HUMAN_TODO.md`.

For the chain session:
- The recipe for the full verify in the briefs has the trap described above: any edit in the package after the last typecheck makes the verify itself write `.turbo/turbo-typecheck.log`, about when vitest starts. For the later TADT steps: run `node tools/verify.mjs --only typecheck` directly before the full verify, or leave `.turbo` out of the gate's walk.
- `targetingOf` and `bidOf` return plain results that TADTS07 turns into TikTok's fields; `amountOf` (bid.ts) and `runTimes` (days.ts) are there for it too.
- That a bid must be lower than the daily budget is checked in `createCampaign` only: the ad group's request does not know the campaign's budget.

Rule 14: no search was recorded and nothing was copied. SHA-256 comes from the installed `@noble/hashes`; days, languages and scripts use `Intl` and Unicode classes, as the brief says. `THIRD_PARTY.md` is unchanged.

Deviations (reasons in `docs/DECISIONS.md`):
- Only the status `paused` is accepted; `active` is refused, where Q41.910 has a word for it.
- `sameAsSent` counts a field returned as `null` as different, and `createCampaign` compares `budget_optimize_on` too.
- A bid not lower than the daily budget is refused (`bid_not_supported`).
- TikTok's last start (2028-01-01) and last end (2038-01-01) are named in the note, not checked.
- The signs ©, ® and ™ alone pass as no emoji.
- The marker must stand in the name as `findByMarker` looks for it; for that `holds` in `src/find.ts` (a file of TADTS05) is now exported.
- `test/days-run.ts` is not named among the owned paths; it holds the tests both day files run.

Skipped: the live check `node tools/ads/live-tiktok.mjs` (built by TADT2, needs a TikTok account): `docs/HUMAN_TODO.md`, TADT-5.
