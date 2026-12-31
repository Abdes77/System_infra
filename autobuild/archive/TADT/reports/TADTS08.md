STATUS: DONE

TADTS08 · Media and ads

Verify: exit 0 in 1203 s

Built: `src/media.ts` (`uploadImage`, `uploadVideo`, `videoState`) and `src/create-ad.ts` (`createAd`); lines in `src/index.ts`, `src/notes.ts`, `src/vendor/words.json` (`callsToAction`) and `test/open.ts`; fixtures of the four operations; `test/media.test.ts`, `test/create-ad.test.ts`; six lines in `docs/DECISIONS.md`, five in `docs/HUMAN_TODO.md`.

## Done when

1. Fixture check of the plan (check 3 of `autobuild/plan.json`, run as written): exit 0. Checks 1 (contract hash), 2 (package tests) and 4 (behaviour script): exit 0. Fixtures (build, answer, error): `createAd` 7, 2, 5; `uploadImage` 1, 2, 3; `uploadVideo` 1, 2, 2; `videoState` 1, 4, 2. Each has a page and a day; all four operations have a `WIRE_NOTES` entry and are out of `test/open.ts`.
2. Build fixtures: `build-website-*` and `build-lead-*`, each with `tt-user`, `bc-auth-tt` and `customized-user`; `build-two-videos` has a 9:16 and a 16:9 video, each with the cover of its ratio, five texts, and is made stopped.
3. `create-ad.test.ts`, "what TikTok does without being asked": one test reads the status in the body of every build fixture of `createCampaign`, `createAdGroup` and `createAd` (the operations of the package that create something with a status); one reads `creative_auto_add_toggle`, `creative_auto_enhancement_strategy_list`, `dark_post_status` and the absence of `auto_add_rule` in 16 ad bodies, of all three identities, website and lead.
4. "is unknown with …" (seven cases: another status, a running ad asked for stopped, `FROZEN`, `null`, and three switches found on) and "is unknown without the id of the ad" (eight forms of the id, with ids of creatives beside it). For uploads, "is unknown without the id" and "reads the video from a list with one entry only".
5. The table in "no member of the input is lost" is typed by `keyof CreateAdInput`, so a new member does not compile without its lines. Each row names every body field that changes, or the refusal. The members that change nothing are the ones the brief allows, and a test checks that the note names them. The identity refusals stand in "is needed, in the form of listIdentities", those of the media in `media.test.ts`.
6. Commands:
   - `pnpm --filter @erp/ads-wire-tiktok typecheck`: exit 0.
   - `pnpm exec biome check --write packages/ads-wire-tiktok`: it formatted new files only; `--only lint` afterwards: exit 0.
   - `pnpm test packages/ads-wire-tiktok`: 32 files, 1,340 tests passed.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - Full verify, one run: `VERIFY-END exit 0 in 1203 s`; 1,434 test files passed, 26 skipped; 52,081 tests passed, 46 skipped, 0 failed. It started after the last change in the package (tested on its JSON), and both new test files passed in it.
7. The headings are below. Checks 5 and 6 of the plan read this report, so they could not be run as written before it.

Not confirmed:
- createAd, the call to action (all build fixtures with a linked account, and the lead ones with a custom identity): the website guide says "`call_to_action_id` is required" with `TT_USER` and `BC_AUTH_TT`, the lead guide has `call_to_action_list` as "Not specified". Whether TikTok refuses or ignores the list is not said.
- createAd: whether `creative_auto_enhancement_strategy_list: []` switches the default off in an account TikTok approved for it. The page on automatic enhancements (doc 1855450880142402) was searched too, only in part, and gave no answer.
- createAd: whether a custom identity is still taken on TikTok; the page says no, for old accounts too.
- createAd: what `call_to_action_list` holds in the answer (`answer-website`, `answer-lead`). It is not read.
- uploadVideo: what the same video sent twice gives. The page's introduction says the existing video, its table a new id.
- videoState: what the answer looks like for a video that is still being worked on (`answer-no-displayable`, `answer-not-listed`).
- All stand in `WIRE_NOTES` and as five TADT-5 lines in `docs/HUMAN_TODO.md`.

For the chain session:
- **The call to action needs a decision before the first real ad.** With the only identities TikTok still takes, its guides want `call_to_action_id`, the id of a call-to-action portfolio, and `CreateAdInput` has no member for it. TADT2 needs an extra operation that makes the portfolio (`/creative/cta/recommend/`, then `/creative/portfolio/create/`) and a way to pass its id to `createAd`. One is needed per account, goal and language, and TikTok then chooses the words, not the tenant. The live check should also look at the returned `call_to_action_list`: empty means ignored.
- The live check should expect a refusal for `CUSTOMIZED_USER`: a tenant needs a linked TikTok account.
- `videoState` can stay `running` for ever for a video that can never be used: the caller must have a time limit.
- After a lost answer to `uploadImage`, the same file name is refused (40911) and the id is not told: repeat with another name.
- A cover should have the ratio of its video. Without one the first picture is sent, as the brief says, and TikTok may refuse it.
- TikTok's own label for AI-made content (`aigc_disclosure_type`) is valid only with a custom identity, and the contract has no member for it. If the platform makes videos with AI, someone must decide how that is told on TikTok.

Rule 14: no search was made and nothing was copied: all of it is specific to TikTok's API. `THIRD_PARTY.md` is unchanged.

Deviations (reasons in `docs/DECISIONS.md`):
- An ad returned with one of the switches on is `unknown` too; the brief names only the id and the status. Without this, an empty enhancement list that TikTok does not take as "none" would pass as success.
- No text, or an empty one, is `text_not_supported`: the brief gives the range 1 to 5 but no code for none. The same for an empty file name.
- `uploadImage` with `bytes` or `uploadUrl` beside a `url` sends the link.
- `videoState` reads `null` in place of the list as empty; an answer without `list` is an error.

Fields whose default was checked and that are not sent, because they are off by default or do not apply: `product_info_enabled` (`UNSET`), `catalog_creative_toggle` (false, catalogs only), `auto_bind_enabled` (false, valid only with Smart Fix), `pre_review_enabled` (false), `thumbnail_mode` (search campaigns only).

Skipped: the live check `node tools/ads/live-tiktok.mjs` (built by TADT2, needs a TikTok account): `docs/HUMAN_TODO.md`, TADT-5.
