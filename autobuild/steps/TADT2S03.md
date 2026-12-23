# TADT2S03 · The speaker: accounts, objects, media, figures

- Mark: free. Test code in our own folder, written from fixtures and types that are in `main`. No package, lock or rules file changes: the two
  dependency lines come with TADT2S05 (contract section 2). May be built beside TADT2S01.
- Requirements: Q41.1503 (the types), Q41.1504. Print them: `node autobuild/steps/tadt2-checks.mjs req Q41.1503 Q41.1504`.

## Outcome

There is a stand-in that understands TikTok's **real** requests and answers in TikTok's **real** form, so that the finished wire can later run against
the simulated platform. It is no kinder than TikTok: what TikTok would refuse as malformed, it refuses. It was written without the wire's code, so a
mistake of the wire shows.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 6 7`
- `packages/ads-wire-tiktok/src/wire.ts` (types), the head comment of `packages/ads-wire-tiktok/test/support.ts` (the form of a fixture) and the
  fixtures of your operations: `packages/ads-wire-tiktok/test/fixtures/<operation>/*.json`
- **Not** the other files of `packages/ads-wire-tiktok/src/`: that is the point of Q41.1504. A word the fixtures do not show comes from TikTok's page
  named in the fixture's `source.page`

## Owns

- `packages/server/test/advertising/platforms/tiktok/speaker-types.ts` (section 6 of the contract, word for word)
- `packages/server/test/advertising/platforms/tiktok/speaker-request.ts` (one request read strictly),
  `packages/server/test/advertising/platforms/tiktok/speaker-hear.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-say.ts`,
  `packages/server/test/advertising/platforms/tiktok/speaker.ts` (puts them together)
- `packages/server/test/advertising/platforms/tiktok/unheard.json`
- `packages/server/test/advertising/platforms/tiktok/fixture-check.ts`, `packages/server/test/advertising/platforms/tiktok/speaker.test.ts`

## Do not change

- `packages/ads-wire-tiktok/**`; everything else; `autobuild/` but for your report and `FINDINGS.md`.

## Interfaces and what is settled

- **18 operations here:** `listAccounts`, `getAccount`, `listIdentities`, `listObjects`, `getObject`, `findByMarker`, `findTargets`, `readFigures`,
  `createCampaign`, `createAdGroup`, `createAd`, `setStatus`, `setBudget`, `setEndDay`, `setBid`, `uploadImage`, `uploadVideo`, `videoState`. The
  other five are TADT2S04's, the button's three TADT2S02's, the manager's TADT2S13's. So hearing and saying are tables by operation, and a table can
  be added: `createTiktokSpeaker(world: SpeakerWorld, more?: readonly SpeakerPart[]): Speaker`, `SpeakerPart = { hears(request: Asked): Heard | null;
  says: Record<string, (heard: Heard, value: Json) => Json> }`. `speaker*.ts` import from the wire with `import type` only.
- `SpeakerWorld`: what a request does not say and TikTok knows: `account(id: string): { currency: string; digits: number; timeZone: string } | null`,
  `byHand?(kind, id): boolean` (made on the ordinary path; default false), `now(): string`. Amounts are decimal numbers of the account's currency; end
  and start times are UTC and become days in the account's zone. Reuse `Intl` for zones; no new package.
- **Reading a request strictly** (`speaker-request.ts`): host `business-api.tiktok.com`, prefix `/open_api/v1.3/`, the path ends in `/`; method as in
  the fixtures; header `Access-Token` holds exactly `{{secret:oauthAccessToken}}` and stands in `secrets`; a body only with `Content-Type:
  application/json`; no name twice; every id is text of digits; every member of query and body is known for that path and has the type of the
  fixtures; the required ones are there. Else it throws an `Error` that names path and member. The lists of members come from the `build*` fixtures
  and the page; write them out, do not derive them from the fixture at run time.
- **Hearing** gives the input as `wire.ts` types it. What the wire takes and never sends stands in `unheard.json`: `{ "<operation>": { "<member
  path>": "<reason>" } }`, paths like `videos[].ratio`. Expected there: `requestId` (sent as a hash), `businessName`, the ratio of media, labels of
  places and targets, `parentId` of a single object, `campaignId` of an ad and of `setEndDay`, start, end, bid and targeting of a campaign, `mime`,
  `bytes`, `uploadUrl`, `goal` where `visits` and `sales` are one objective, and `cursor` (the wire's own text). For `cursor` you give null for page
  1, else the page number as text.
- **Twins.** Two operations can send the same request: `getAccount` and the account stage of `listAccounts`; `listObjects` and `findByMarker` for ad
  groups and ads; Hear the first of each pair, and list the fixtures in a constant `TWINS` that the check accepts, with the reason.
- **Lists in stages.** `listAccounts` asks `/bc/get/`, then `/bc/asset/get/`, then `/advertiser/info/`; `listIdentities` asks three kinds;
  `listObjects` the Smart+ path, then the ordinary one. Each request is heard as that operation, and `say` gives of the items only what that path
  would show: the centres (`managerId`) of the accounts; the ids below the one centre asked; identities of the one kind; objects `byHand` on the
  ordinary path, the others on the Smart+ path. Notes `say` needs from the request are kept in a `WeakMap` by the `Heard` object, never as members of
  it.
- **Saying.** `200` with `{ code: 0, message: 'OK', request_id, data }`; page sizes of TikTok's requests; `page_info` right for the page
  (`total_number` counts all rows so far, and one more when there is a next page). A page that is not full though there is a next one: throw, TikTok
  would not give it. A create and an update give back the object as TikTok does. An error is `200` with TikTok's numeric code, or `http_<status>`
  without a readable body, or `error_list` for a status change (code 0 and an entry in `error_list`).
- **The local check** (`fixture-check.ts`, replaced by TADR's in TADT2S05): for each `build*` fixture of an operation: heard, and `input` equal but
  for the names of `unheard.json`, each of which must not stand in the request; `accountId` equals the fixture's `account`. For each `answer*` fixture
  with a value: `say` of that value, then `wire.operations.<name>.parse` of `packages/ads-wire-tiktok/src/index.ts` gives the value again; member
  names and types of what was said occur in an answer fixture of that operation. For each `error*` fixture whose error has a code of TikTok: `say`
  with the code, parsed: the same class. A fixture that cannot hold is listed by name with its reason; at most six.

## Done when

- `speaker.test.ts` runs the check over all 18 operations and fails when an operation, a fixture folder or a `build*` fixture is left out
- **Eight broken speakers**, made in the test by changing one thing, are each found: a renamed member accepted, a number for an id accepted, an amount
  in minor units, the day in UTC, a missing next page, a swapped account id, an unknown member let through, a name on `unheard.json` that is sent
- **Four faults planted in a request** the real wire built (a renamed member, a budget times 100, a swapped id, a removed `primary_status`) are
  refused or heard as something else
- `node autobuild/steps/tadt2-checks.mjs free`, `types`, `contract` pass
- `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok/speaker.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S03` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S03` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`, and
  the lines `Rule 14:`, `Provides:`, `Unheard:`, `Not held:` (fixtures the check leaves out)

## Out of scope

- Leads, forms, conversions, results (TADT2S04); the button (TADT2S02); the manager (TADT2S13); a connection to the simulated platform (TADR's
  `connect.ts`).

## Review

By an agent that did not see the work, on Opus at high effort. Take five requests of the wire, change one thing in each that TikTok's page forbids,
and see whether the speaker still answers. Look for code that repeats the wire's own reading instead of TikTok's page.
