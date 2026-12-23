STATUS: DONE

TADTS09 · Status, budget, end day and bid

Verify: exit 0 in 1160 s

Built: `src/change.ts` (`setStatus`, `setBudget`, `setEndDay`, `setBid`, all read by one function `confirmChange`); lines in `src/index.ts`, `src/notes.ts` and `test/open.ts`; fixtures of the four operations; `test/change.test.ts`; seven lines in `docs/DECISIONS.md`, four in `docs/HUMAN_TODO.md`, one in `autobuild/FINDINGS.md`. `src/vendor/words.json` needed no line.

## Done when

1. Fixture check of the plan (check 3 of `autobuild/plan.json`, run as written): exit 0. Checks 1 (contract hash), 2 (package tests) and 4 (behaviour script): exit 0. Fixtures (build, answer, error): `setStatus` 3, 4, 9; `setBudget` 2, 1, 5; `setEndDay` 1, 1, 3; `setBid` 2, 2, 3. Each has a page and a day; all four operations have a `WIRE_NOTES` entry and are out of `test/open.ts`.
2. `test/change.test.ts`, describe `a stop that TikTok did not make`: 25 answers for each of campaign, ad group and ad, each read twice (ids as text, and as numbers of 19 digits). They hold the eight the brief names (our id in `error_list`, in both lists, in none, another id only, the other status, empty `data`, no `data`, `data` a list) and others, such as `null`, an object in place of a list and a failure that names nobody. All must be class `unknown`, outcome `unknown`. Three more tests per kind: lists outside `data`, another `code`, and one id stated twice with different statuses (that last one returns at once for ads, which have one status for all).
3. Budget, end day and bid: the tables "is unknown with …" cover an answer without the value, with another value, with another schedule type, budget mode or bid type, another id, empty `data`, no `data` and `data` as a list. "of an ad group is never success, and the note says so" covers the ad group budget.
4. Exact body keys: `toStrictEqual` on the whole body in "is sent with one id and nothing else", "is all that is sent, once, and never for later", "is all that is sent: the last second of the day …" and "is all that is sent: %s". Refusals: "refuses what TikTok has not", "is refused when it is no amount or no object", "is refused for an ad and a keyword", "is refused when it is over already, or is no day" (to the second), "is refused for none or several ad groups …", "is refused where TikTok cannot change it".
5. 19 digits: "a change of status that TikTok made" reads the ids as numbers for all three kinds, and checks that the next id, the same number for a double, is not taken for ours. The updates have the same check for success; `setStatus/answer-id-as-number.json` is the fixture.
6. Commands:
   - `pnpm --filter @erp/ads-wire-tiktok typecheck`: exit 0.
   - `pnpm exec biome check --write packages/ads-wire-tiktok`: it formatted new files only; `--only lint` afterwards: exit 0.
   - `pnpm test packages/ads-wire-tiktok`: 33 files, 1,499 tests passed.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - Full verify, two runs. Run 1: `VERIFY-END exit 1 in 1110 s`, two tests red in one file outside the package (below). Run 2: `VERIFY-END exit 0 in 1160 s`; 1,461 test files in the run, 52,240 tests passed, 46 skipped, 0 failed. It started after the last change in the package.
7. The headings are below. Checks 5 and 6 of the plan read this report, so they were not run as written before it.

Beyond the brief: 19 faults were put into `change.ts` one at a time (a check of `error_list`, id, status, value or type removed, and others); `change.test.ts` and `conformance.test.ts` went red for each. The file was restored and compared.

Failed in run 1, outside this package: `packages/server-admin/test/fleet/alert-rules.test.ts`, "credits_pending raises a computed month not applied 6 days after its end, within the window only" and "rulesPart evaluates the rules through its deps and emails through alert.env". The file passes alone (12 of 12, once) and passed in run 2. Track T11E had already recorded the same file (`credits_pending` races with the credits tests). Row TADT-TADTS09-1 in `autobuild/FINDINGS.md`; not repaired here.

Not confirmed:
- setStatus: how the path for ads reports a failure. Its page has no `error_list`; an id missing from `smart_plus_ad_ids` is the only sign (`error-ad-not-listed`).
- setStatus: a code in an entry of `error_list`. The pages have only `error_message`; the names `error_code` and `code` are a guess (`error-list-own-code`). Also not described: an id in both lists, in none, or only other ids in `error_list`, ids as numbers, and what stopping a stopped object answers.
- setBudget: whether the path for ad groups can answer code 0 and change nothing, and that it takes a number (table float, example text); what the campaign path answers when the budget was not changed.
- setEndDay: what is answered when the end was not changed, whether an end is still stated with `SCHEDULE_FROM_NOW`, and whether an ended ad group runs again when its end moves on.
- setBid: `conversion_bid_price` for a lead form (the page does not name `LEAD_GENERATION`), and the answer for an ad group without a bid.
- The main points stand in `WIRE_NOTES` and as four TADT-5 lines in `docs/HUMAN_TODO.md`.

For the chain session:
- `setBudget` for an ad group never answers success, by design. The server must read the value back each time; without that step such a change stays `unknown` for ever.
- A stop that TikTok reports in `error_list` without a code is class `unknown`, outcome `unknown`. The watchdog must send a stop again on `unknown` too, not only on `not_applied`.
- `setBid` changes the bid of every ad group of the campaign, also those not named. A mirror of the other ad groups is out of date after it.
- The end of an ad group can be moved, but one made without an end cannot get one under a daily budget. Campaigns made by hand in a connected account can therefore refuse `setEndDay`.
- `setEndDay` gives back the id of the ad group, not of the campaign.
- TikTok wants a bid lower than the budget. `setBid` and `setBudget` each see only one of the two, so the kernel must check it.

Rule 14: no search was made and nothing was copied: all of it is specific to TikTok's API. `THIRD_PARTY.md` is unchanged.

Deviations (reasons in `docs/DECISIONS.md`):
- A campaign returned with a lifetime budget, or with a budget that raises itself, is `unknown` after `setBudget`; the brief names only the id and the amount.
- An answer to `setEndDay` that states another `campaign_id` is `unknown`.
- An entry of `error_list` with its own code has outcome `unknown`, whatever its class, when the object is also listed as changed.
- `setBid` for a campaign is refused as `not_supported` (Q41.911), not `bid_not_supported`.

Skipped: the live check `node tools/ads/live-tiktok.mjs` (built by TADT2, needs a TikTok account): `docs/HUMAN_TODO.md`, TADT-5.
