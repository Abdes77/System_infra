# TADT2S03a · The speaker: frame, check, and what is read

- Mark: free. Test code in our own folder, written from fixtures and types that are in `main`. No package, lock or rules file changes: the two
  dependency lines come with TADT2S05 (contract section 2). Built beside TADT2S01. **When the orchestrator's prompt says that a pair runs, you do not
  run `save`**: you end with every other check green and the report without the line `Verify:`, which the orchestrator adds (contract section 3).
- Requirements: Q41.1503 (the types), Q41.1504. Print them: `node autobuild/steps/tadt2-checks.mjs req Q41.1503 Q41.1504`.

## Outcome

The frame of a stand-in exists that understands TikTok's **real** requests and answers in TikTok's **real** form, and it speaks everything that is
read: accounts, identities, objects, places, figures. It is no kinder than TikTok: what TikTok would refuse as malformed, it refuses. It was written
without the wire's code, so a mistake of the wire shows. Later steps add a file and one line each.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 6 7`
- `packages/ads-wire-tiktok/src/wire.ts` (types), the head comment of `packages/ads-wire-tiktok/test/support.ts` (the form of a fixture) and the
  fixtures of your operations: `packages/ads-wire-tiktok/test/fixtures/<operation>/*.json`
- **Not** the other files of `packages/ads-wire-tiktok/src/`: that is the point of Q41.1504. A word the fixtures do not show comes from TikTok's page
  named in the fixture's `source.page`

## Owns

- `packages/server/test/advertising/platforms/tiktok/speaker-types.ts` (section 6 of the contract, word for word),
  `packages/server/test/advertising/platforms/tiktok/speaker-request.ts` (one request read strictly),
  `packages/server/test/advertising/platforms/tiktok/speaker.ts` (the frame and the list of parts),
  `packages/server/test/advertising/platforms/tiktok/speaker-read.ts` (the first part)
- `packages/server/test/advertising/platforms/tiktok/fixture-check.ts`, `packages/server/test/advertising/platforms/tiktok/speaker.test.ts`

## Do not change

- `packages/ads-wire-tiktok/**`; everything else; `autobuild/` but for your report and `FINDINGS.md`.

## Interfaces and what is settled

- **8 operations here:** `listAccounts`, `getAccount`, `listIdentities`, `listObjects`, `getObject`, `findByMarker`, `findTargets`, `readFigures`.
  TADT2S03b adds ten (creates, changes, media), TADT2S04 five, TADT2S02 the button's four, TADT2S13 the manager's nine. **They only add files and one
  line in `PARTS` of `speaker.ts`**; no other file of yours changes for them. So:
  ```ts
  /** One request, read strictly: the path below /open_api/v1.3, members of query and body as values. */
  export interface Asked { method: 'GET' | 'POST'; path: string; fields: Readonly<Record<string, Json>>; headers: Readonly<Record<string, string>> }
  export interface SpeakerPart {
    /** The operations of this part, as the check must find them. */
    operations: readonly string[];
    /** `GET /campaign/get/` -> the members TikTok knows there, their type and whether they are required. */
    paths: Readonly<Record<string, PathRule>>;
    hears(asked: Asked, world: SpeakerWorld): Heard | null;
    says: Readonly<Record<string, (heard: Heard, value: Json, world: SpeakerWorld) => { data: Json } | WireResponse>>;
    /** operation -> member path -> why the wire takes it and does not send it. */
    unheard: Readonly<Record<string, Readonly<Record<string, string>>>>;
    /** Fixtures that another operation sends in the same words: `<operation>/<file>` -> the operation heard. */
    twins?: Readonly<Record<string, string>>;
  }
  export const PARTS: readonly SpeakerPart[];
  export function createTiktokSpeaker(world: SpeakerWorld, parts?: readonly SpeakerPart[]): Speaker;
  ```
  Two parts that both hear one request, or both say one operation: an error. `speaker*.ts` import from the wire with `import type` only.
- `SpeakerWorld`: what a request does not say and TikTok knows: `account(id: string): { currency: string; digits: number; timeZone: string } | null`,
  `byHand?(kind, id): boolean` (made on the ordinary path; default false), `now(): string`. Amounts are decimal numbers of the account's currency; end
  and start times are UTC and become days in the account's zone. Reuse `Intl` for zones; no new package.
- **Reading a request strictly** (`speaker-request.ts`): host `business-api.tiktok.com`, prefix `/open_api/v1.3/`, the path ends in `/`; method as in
  the fixtures; header `Access-Token` holds exactly `{{secret:oauthAccessToken}}` and stands in `secrets`; a body only with `Content-Type:
  application/json`; no name twice; every id is text, and of digits but for pictures and videos; every member of query and body is known for that path
  and has the type of the fixtures; the required ones are there. Else it throws an `Error` that names path and member. The lists of members come from
  the `build*` fixtures and the page; write them out, do not derive them from the fixture at run time. Each part gives its own paths and members; the
  frame has none. A path may stand in two parts (`/advertiser/balance/get/`): the part whose rule the request fits hears it.
- **Hearing** gives the input as `wire.ts` types it. What the wire takes and never sends stands in `unheard` of the part, with paths like
  `videos[].ratio`. Expected here: `parentId` of a single object, `marker` of a list by parent, `cursor` (the wire's own text). For `cursor` you give
  null for page 1, else the page number as text. (Q41.1504 wants one `unheard.json`; TADT2S05 writes it from the parts, contract 5.19.)
- **Twins.** Two operations can send the same request: `getAccount` and the account stage of `listAccounts`; `listObjects` and `findByMarker` for ad
  groups and ads. Hear the first of each pair, and list the fixtures in `twins`, which the check accepts.
- **Lists in stages.** `listAccounts` asks `/bc/get/`, then `/bc/asset/get/`, then `/advertiser/info/`; `listIdentities` asks three kinds;
  `listObjects` the Smart+ path, then the ordinary one. Each request is heard as that operation, and `say` gives of the items only what that path
  would show: the centres (`managerId`) of the accounts; the ids below the one centre asked; identities of the one kind; objects `byHand` on the
  ordinary path, the others on the Smart+ path. Notes `say` needs from the request are kept in a `WeakMap` by the `Heard` object, never as members of
  it.
- **Saying** (the frame does the envelope): `200` with `{ code: 0, message: 'OK', request_id, data }`; page sizes of TikTok's requests; `page_info`
  right for the page (`total_number` counts all rows so far, and one more when there is a next page). A page that is not full though there is a next
  one: throw, TikTok would not give it. An error is `200` with TikTok's numeric code, or `http_<status>` without a readable body, or `error_list` for
  a status change (code 0 and an entry in `error_list`).
- **The local check** (`checkPart(part)` in `fixture-check.ts`; replaced by TADR's in TADT2S05): for each `build*` fixture of an operation of that
  part: heard, and `input` equal but for the names of the part's `unheard`, each of which must not stand in the request; `accountId` equals the
  fixture's `account`. For each `answer*` fixture with a value: `say` of that value, then `wire.operations.<name>.parse` of
  `packages/ads-wire-tiktok/src/index.ts` gives the value again; member names and types of what was said occur in an answer fixture of that operation.
  For each `error*` fixture whose error has a code of TikTok: `say` with the code, parsed: the same class. A fixture that cannot hold is listed by
  name with its reason; at most six.

## Done when

- `speaker.test.ts` runs the check over every part in `PARTS`, so that a later part needs no change there; it fails when an operation of a part has no
  fixture folder or a `build*` fixture is left out
- **seven broken speakers**, made in the test by changing one thing, are each found: a number for an id accepted, an amount in minor units, the day in
  UTC, a missing next page, a swapped account id, an unknown member let through, a name in `unheard` that is sent
- three faults planted in a request the real wire built (a renamed member, a swapped id, a removed `primary_status`) are refused or heard as something
  else
- `node autobuild/steps/tadt2-checks.mjs free`, `types`, `contract` pass; `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/speaker.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S03a` exit 0; last,
  **builder only, and not while a pair runs**, `node autobuild/steps/tadt2-checks.mjs save TADT2S03a` ends with exit 0 and the report has its line
  `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`, `Unheard:`, `Not held:` (fixtures the check leaves out)

## Out of scope

- Creates, changes, media (TADT2S03b); leads, results (TADT2S04); the button (TADT2S02); the manager (TADT2S13); a connection to the simulated
  platform (TADR's `connect.ts`).

## Review

By an agent that did not see the work, on Opus at high effort. Take five requests of the wire, change one thing in each that TikTok's page forbids,
and see whether the speaker still answers. Look for code that repeats the wire's own reading instead of TikTok's page, and for anything a later part
would have to change in the frame. A reviewer does not run the full `pnpm verify` (contract section 1).
