STATUS: DONE

A pair runs: `save` and a full `pnpm verify` were not run, so there is no `Verify:` line.

`TTK` below is `packages/server/test/advertising/platforms/tiktok`.

## Done when

- The check of TADT2S03a runs over the ten through `PARTS`, and a test counts 18 operations heard: `node autobuild/steps/tadt2-checks.mjs tests TTK/speaker-change.test.ts TTK/speaker.test.ts` -> `Tests  96 passed (96)`, `tadt2-checks tests: ok` ("hears each of them from a request of the fixtures": 18).
- Traits read by the real wire, each on and off: same run. `madeRunning` and `otherAnswer` give `answer_differs`; `stopsNothing` and `errorList` are errors; 40911 is `conflict`; `videoRuns` keeps the state `running`; `videoFails` gives `failed`.
- Five broken speakers are found (a renamed member accepted, a budget times 100, the end day in UTC, an ad without its identity, an update with the old amount): same run, block "broken speakers are found".
- `tadt2-checks.mjs free` -> ok; `types` -> `0 errors in our files`, ok; `contract` -> ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each exit 0; `tadt2-checks.mjs scope TADT2S03b` -> ok.
- `save`: not run, as the prompt says for a pair.
- `cases --step TADT2S03b` is not among this step's checks; no case names the step.

Rule 14: no new package or copied file; `Intl` for zones, `URL`, `URLSearchParams` and `JSON` for reading. A free step may import only `node:`, `vitest`, its folder and the wire, so the small rule reader of TADT2S03a is reused.

Size: 938 + 322 (speaker-change.ts, speaker-media.ts and the mends; speaker-change.test.ts). Above the aim of 770, under 1,500.

Provides: the changing operations of the TikTok stand-in, `changeParts` and `mediaPart`, with their traits, now in `PARTS`:
- `TTK/speaker-change.ts`: `changeParts(traits?: Traits): readonly SpeakerPart[]` (the change part, then `mediaPart`), `Traits` (`madeRunning`, `otherAnswer` = name of a member of the answer, `stopsNothing`, `errorList`, `nameTaken: readonly string[]` of file names, `videoRuns: n` per video, `videoFails`). State (the count of `videoState`) lives in the parts, so one `changeParts()` per simulated platform.
- `TTK/speaker-media.ts`: `mediaPart(traits?: Traits): SpeakerPart`.
- `TTK/speaker.ts`: `PARTS` is `[readPart, ...changeParts()]`. A speaker with traits is `createTiktokSpeaker(world, [readPart, ...changeParts(traits)])`.
- `TTK/speaker-request.ts`: `dayIn(instant: number, timeZone: string): string`; a list type takes `min`.
- `unheard` keys are an operation or one fixture `<operation>/<file>`; names are members or dotted paths (`targeting.places.label`, `images.ratio`).
- Heard: `setStatus`, `setBudget`, `setEndDay`, `setBid` have the object in `objectIds`; `createAdGroup` the campaign, `createAd` the ad group, `videoState` the video; `createAd` with `BC_AUTH_TT` has the Business Center as `managerId`. A `setEndDay` value `{id}` is not said (TikTok answers with the ad group of the request).

Unheard: `createCampaign.requestId` (hash), `.startDay`, `.endDay`, `.bid`, `.targeting`, `.goal` (the sales and visits fixtures); `createAdGroup.requestId`, `.targeting.places.label`, `.targeting.excludedPlaces.label`, `.targeting.targets.label`, `.goal` (the fixtures of visits and sales), `.startDay` (build-clicks-price: a past day is sent as now), `.targeting.languages` (two fixtures with a region), `.categories` (build-restricted: they stand on the campaign); `createAd.requestId`, `.businessName`, `.campaignId`, `.images.ratio`, `.videos.ratio`, `.finalUrl` (the three lead fixtures), `.images` (build-two-videos: one cover for each video); `uploadImage.mime`; `setStatus.parentId`; `setEndDay.campaignId`. `marker` is not named: it is heard from the end of the name. `bytes` and `uploadUrl` are heard as null, as given.

Not held: none added; the six of TADT2S03a stay.

Deviations:
- Two rules of TADT2S03a's check were wrong for this part and are mended (`fixture-check.ts`). A name in `unheard` "stands in the request" now means as a whole value, not as part of a longer text: the goal `sales` stands inside `sales_destination`, `visits` inside the campaign's name. And `unheard` may name a path below a member and one fixture, so that a label or a ratio can be left out without leaving out the whole targeting or media.
- The check also refuses a create of an ad without identity now ("accepted with no identity"): the real wire accepts an answer without one, so the broken speaker "an ad without its identity" is one that hears it.
- The stand-in is stricter than TikTok where `Heard` cannot express TikTok's default or choice: `budget_auto_adjust_strategy` `UNSET` required, only placement TikTok, automatic targeting without suggestions, `dark_post_status` only `ON`, no fixed video, one object per status change, one ad per creative format, no member the wire's requests do not send (excluded places, excluded audiences, zip codes).
- Read from TikTok's pages (1843312852800706, 1843314887930946, 1843317390059522, 1739067433456642, 1737174886619138, on 23 December 2026): name limits without emoji, `request_id` 64-bit, a start at most 12 hours past and not after 2028, an end not after 2038, up to 50 creatives and 5 texts, the call-to-action list, a file name of at most 100 characters. Not held: a length limit of `ad_text` (the page names none), limits of a budget or a bid, the list of language codes (two letters, `zh-Hans`, `zh-Hant` are taken), and the age and gender limits of a special industry (the ad group's request does not say the industry).
- `errorList` changes the status changes and the ad group's budget only: the fixtures show no `error_list` for a campaign, end day or bid update.
- `TADT2S05` replaces the check with TADR's: that one must know the per-fixture and dotted names of `unheard`, or the part must be given its form.

Also changed: packages/server/test/advertising/platforms/tiktok/fixture-check.ts (mended, see Deviations); packages/server/test/advertising/platforms/tiktok/speaker-request.ts (a list type may allow no entry, `min`, for `creative_auto_enhancement_strategy_list: []`; new `dayIn`); packages/server/test/advertising/platforms/tiktok/speaker.ts (besides the `PARTS` line: `error_list` also for `setBudget`, which the wire's fixture `setBudget/error-list.json` shows and which has no `status` in its input)

Skipped: none

Lines for docs/DECISIONS.md:
- TADT2S03b: the stand-in's check takes a name of `unheard` as sent only when it stands as a whole value, and `unheard` may name a dotted path and one fixture, because parts of a member (labels, ratios, a past start day) are not sent while the rest is.
- TADT2S03b: the stand-in reads `marker` from the end of the name instead of naming it unheard.
- TADT2S03b: the stand-in is stricter than TikTok where `Heard` cannot express TikTok's default (automatic budget increase, other placements, audience suggestions, organic posts, video fixing).

Verify: exit 0 in 1843 s (1604 test files, 62502 tests)
