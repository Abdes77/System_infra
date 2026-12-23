# TADT2S03b · The speaker: creates, changes, media

- Mark: free, as TADT2S03a, which it needs (`SpeakerPart`, `PARTS`, `speaker-request.ts`, `checkPart`). It may be built while TADT2S01 is still open.
  **When the orchestrator's prompt says that a pair runs, you do not run `save`**: you end with every other check green and the report without the
  line `Verify:`, which the orchestrator adds (contract section 3).
- Requirements: Q41.1504, Q41.1577. Print them: `node autobuild/steps/tadt2-checks.mjs req Q41.1504 Q41.1577`.

## Outcome

The stand-in also speaks everything that makes or changes something at TikTok, with TikTok's own ways: `code` 0 for a stop that did not happen, a name
that is taken, an object that comes back different.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 6 7`
- `packages/ads-wire-tiktok/src/wire.ts` (types), the head comment of `packages/ads-wire-tiktok/test/support.ts` (the form of a fixture) and the
  fixtures of your operations: `packages/ads-wire-tiktok/test/fixtures/<operation>/*.json`
- **Not** the other files of `packages/ads-wire-tiktok/src/`: that is the point of Q41.1504. A word the fixtures do not show comes from TikTok's page
  named in the fixture's `source.page`
- the files of TADT2S03a in `packages/server/test/advertising/platforms/tiktok/` and `Provides:` in `autobuild/reports/TADT2S03a.md`

## Owns

- `packages/server/test/advertising/platforms/tiktok/speaker-change.ts` (creates, status, budget, end day, bid),
  `packages/server/test/advertising/platforms/tiktok/speaker-media.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-change.test.ts`
- one line in `packages/server/test/advertising/platforms/tiktok/speaker.ts` (`PARTS`)

## Do not change

- The frame and the check of TADT2S03a. When a rule there is wrong, mend it, name the file under `Also changed:` and say why.
  `packages/ads-wire-tiktok/**`; `autobuild/` but for your report and `FINDINGS.md`.

## Interfaces and what is settled

- **10 operations:** `createCampaign`, `createAdGroup`, `createAd`, `setStatus`, `setBudget`, `setEndDay`, `setBid`, `uploadImage`, `uploadVideo`,
  `videoState`; together with TADT2S03a 18.
- `unheard`, expected here: `requestId` (sent as a hash), `businessName`, `marker` where it stands only in the name, the ratio of media, labels of
  places and targets, `parentId`, `campaignId` of an ad and of `setEndDay`, start, end, bid and targeting of a campaign, `mime`, `bytes`, `uploadUrl`,
  `goal` where `visits` and `sales` are one objective. Everything else is heard, the constants of the contract (`kind` `feed`, `localServices` false)
  included.
- Two operations share `/smart_plus/adgroup/update/`: `schedule_end_time` is `setEndDay`, a price is `setBid`; both at once is refused. Amounts are
  the account's currency, days its zone (`SpeakerWorld`).
- A create and an update give back the whole object as TikTok does, from the request and the id in the value; the ad's identity stands once per video.
  The ad group's budget path answers an **empty `data`**. A status change names the ids it changed; the ad's path lists bare ids.
- Traits, off by default, given to `changeParts(traits)`: `madeRunning` (a create comes back `ENABLE`), `otherAnswer: member` (one member comes back
  different), `stopsNothing` (code 0, our id not named), `errorList`, `nameTaken: names` (40911), `videoRuns: n` and `videoFails`. They change only
  what is said, and each has a test on and off.

## Done when

- the check of TADT2S03a runs over the ten through `PARTS`, and a test counts 18 operations heard
- `speaker-change.test.ts`: each trait read by the **real wire**: `madeRunning` and `otherAnswer` give `answer_differs`, `stopsNothing` and
  `errorList` are errors, 40911 is `conflict`, `running` stays `running`
- **five broken speakers** are found: a renamed member accepted, a budget times 100, the end day in UTC, an ad without its identity, an update that
  gives back the old amount
- `node autobuild/steps/tadt2-checks.mjs free`, `types`, `contract` pass; `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/speaker-change.test.ts packages/server/test/advertising/platforms/tiktok/speaker.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S03b` exit 0; last,
  **builder only, and not while a pair runs**, `node autobuild/steps/tadt2-checks.mjs save TADT2S03b` ends with exit 0 and the report has its line
  `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`, `Unheard:`, `Not held:`

## Out of scope

- Leads, results (TADT2S04); the button (TADT2S02): this part takes the plain `call_to_action_list`; the manager (TADT2S13).

## Review

By an agent that did not see the work, on Opus at high effort. Send ten changes of the wire, each with one member that TikTok's page forbids or asks
for otherwise, and see whether the speaker says yes. Is there a create that comes back kinder than TikTok's page promises? A reviewer does not run the
full `pnpm verify` (contract section 1).
