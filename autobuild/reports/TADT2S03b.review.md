# Review of TADT2S03b

Six problems found and mended, all in test code. No frozen contract file changed. `TTK` is `packages/server/test/advertising/platforms/tiktok`.

## Found and mended

1. **High: a Business Center in the wrong place was heard as nothing** (`identityOf`, `TTK/speaker-change.ts`). `identity_authorized_bc_id` alone in `ad_configuration`, beside the identity of the videos, was accepted and dropped, also when it named another Business Center than the videos do. The same held for one in `creative_info` beside a custom identity of the ad. Contract section 4, isolation rule 3, allows that id in one place only, so a wire that wrote it twice would have passed. Now refused.
2. **High: custom targeting without `age_groups` was heard as adults only** (`targetingOf`). TikTok sets 18 and older by itself only "for certain ad group creation scenarios" (doc 1788755983247362, read again). A wire that dropped the ages would have passed while the ads could reach minors. Now refused.
3. **Medium: language codes TikTok does not have were accepted**: `zh-Hans` and any two letters. `raj` and `bgc`, which it has, were refused. Now the list of TikTok's page 1737174886619138.
4. **Medium: the check of `unheard` had a hole** (`TTK/fixture-check.ts`). This step let `unheard` name a dotted path or one fixture, but no check looked whether such a name was needed; Q41.1504 asks for a test that fails when a named member does stand in the request. Now a dotted path that is sent, and a name for one fixture that is heard as given, are problems. None of the step's own names was superfluous.
5. **Low: emoji in names.** Flags and keycaps were accepted, and the signs ©, ® and ™ of ordinary names were refused. Both turned round.
6. **Low: an answer less strange than TikTok's.** For custom targeting TikTok gives back `suggestion_audience_enabled: false` although it was not sent (fixture `createAdGroup/answer-manual.json`). The stand-in left it out; now it says it.

Each has a test in `TTK/speaker-change.test.ts`.

## The four files that TADT2S04 also changed

TADT2S04 (commit 5889ac128) mends none of the six, so nothing was left to it. `fixture-check.ts` and `speaker-change.test.ts` are changed here; `speaker-request.ts` and `speaker.ts` are not. I applied its changes on top of these in a temporary folder, since deleted: no conflict, and all 162 speaker tests of the three steps passed.

## Checked

- 47 requests with one thing changed, against TikTok's pages. Two of them, a name with ® and the language `raj`, should be heard and were refused; now they are heard. The other 45 should be refused, because TikTok forbids them or because they are not what our ads ask for (another placement, a lifetime budget). Of these, 9 were heard before the mends and 1 is heard now: an end day that is already over, in `setEndDay` (see below).
- The traits, on and off, are read by the real wire. The five broken speakers are found, each for the reason its test names.
- The list of calls to action against TikTok's page: five words are missing, none of which the wire's input can ask for.
- No secrets. No code of the wire is repeated and no file was copied, so no row in `THIRD_PARTY.md`.

## Left as it is

- **Kinder than TikTok's page: an ad with a custom identity (`CUSTOMIZED_USER`) is accepted for the TikTok placement.** The page says such ads "are no longer supported" there. Two fixtures of the wire send it, and the check must hear every fixture. It is a known open point (`docs/HUMAN_TODO.md`, TADT-5; live point `custom_identity`), and TADT2S02 refuses this identity.
- A plain `call_to_action_list` with a linked identity on a website ad is accepted; TikTok's page asks for `call_to_action_id`. The brief decides this; TADT2S02 builds the button.
- An end day already over is accepted in `setEndDay`: the page of the update does not forbid it.
- A start that is not the beginning of a day is accepted. A start written in UTC by mistake is found by the fixtures west of UTC, but would be missed for an account east of it.
- An image link with `http` is refused, though TikTok's page allows it. Stricter, and not among the builder's deviations.

## Commands

- `node autobuild/steps/tadt2-checks.mjs` with `free`, `types`, `contract`, `scope TADT2S03b` and `tests TTK/speaker-change.test.ts TTK/speaker.test.ts` (121 tests): exit 0. One run of the tests passed and then printed that Vite was slow to close; two more runs did not.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The full `pnpm verify` was not run, as contract section 1 says for a reviewer; the `Verify:` line in the builder's report is from before these changes.

Changed after the full run: `packages/server/test/advertising/platforms/tiktok/fixture-check.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-change.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-change.test.ts`, `docs/DECISIONS.md` (one line)
