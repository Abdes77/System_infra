# TADF2S03a · [free] The speaker: its frame, and reading

## Outcome

Test code that reads Meta's real requests and answers in Meta's real form, so that the real wire can later run against the simulated
platform. This step builds the frame, the check against the fixtures, and the seven reads of accounts and objects. A speaker that is kinder
than Meta would hide mistakes of the wire, so it shares no code with it.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1503 Q41.1504 Q41.1551.2`
- `docs/research/advertising-wire-meta.md`: the lines before `### listAccounts` ("Reading"), then the sections `listAccounts`, `getAccount`,
  `listIdentities`, `listObjects`, `getObject`, `findByMarker`, `findTargets`
- `packages/ads-wire-meta/src/wire.ts` lines 85 to 165 and 290 to 330 (types); `node autobuild/steps/tadf2-checks.mjs fixtures listAccounts getAccount listIdentities listObjects getObject findByMarker findTargets`
- `packages/server/test/advertising/platforms/meta/fixtures.ts`
- **Not** the source of the wire's operations: write from the research document and Meta's pages. Look into `src/` only to settle a red test, and
  say so in the report.

## Owns

- `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/unheard.json`
- `PT/speaker-check.ts`, `PT/speaker.test.ts`; `PT/fixtures.ts` (repairs only)

## Do not change

- `PT/cases/**`, `PT/fields.json`; the wire package.

## Interfaces

- `PT/speaker/types.ts`: `Heard` and `Speaker` **word for word** as in Q41.1503 (with `Json`, a local type), under a comment that TADF2S05b
  replaces the file's content by an import from TADR's shared file. No other file declares them.
- `PT/speaker.ts` exports `metaSpeaker(look: Look): Speaker` and `refusalOf(heard, look): string | null`. Its parts stand in `PT/speaker/`:
  `request.ts` (address, query, header, body, secrets taken apart), `answer.ts` (JSON bodies, `paging`, errors), `reads.ts`; S03b, S04a
  and S04b add theirs.
- `Look`: `{ account(id): Money | null; owner(objectId): Money | null; pageOf(objectId): string | null }` with `Money = { accountId, currency,
  digits, timeZone }`. **Why:** `hear` gets the request alone, and a request that names only a campaign (`setBudget`) says neither currency nor
  zone. In the fixture check `look` answers from the fixture's `ctx`; later from the simulated world.
- `PT/speaker-check.ts`: `checkSpeaker(speaker, operations): string[]`, the local half of Q41.1504. TADF2S05b replaces it by TADR's where that does as much.

**Settled**

- `hear` throws for what Meta would refuse as malformed: a wrong host, version or method, an unknown member, a missing `appsecret_proof`, a secret in clear, a
  body that is no JSON, an id with a zero in front.
- **What a request cannot tell.** `unheard.json` is `{ "<operation>" | "<operation>/<fixture file>": ["<member>", ...] }`: members the wire takes
  and never sends (`marker` of `findByMarker`; `parentId` and the like), for one fixture where it depends on the case. What is sent **in another form** is no
  member of that list: `PT/speaker-check.ts` holds a list `HEARD_AS`, per operation a function from the fixture's input to what can be
  heard, each with its reason. In this step: none expected; S03b fills it.
- `findByMarker` is told from `listObjects` by its filter `effective_status`; it is heard without its marker.
- The check, for each operation that is built: each `build` fixture is heard as its input; each `answer` fixture's `value`, said by the speaker, has the member
  names and types of a recorded answer of that operation, **and** the wire's own `parse` reads the same `value` from it; each error said has the form of
  an `error` fixture. A name on `unheard.json` that does stand in the request fails. Operations not yet built stand in one list `OPEN` in the test, which
  must be exactly true; S04b empties it.
- A code is said as Meta writes it: `100/33` is `code` and `error_subcode` with status 400, `803` too, `190` with 401, `account_limit` is 3979,
  `http_500` has no error body. An amount goes out in Meta's unit of the account's currency: own small table of the currencies without decimals, from Meta's page.
- `refusalOf` is empty here but for the Page rule's frame; S04a fills it.

## Done when

- the seven operations pass the check; the 29 others stand in `OPEN`
- `speaker.test.ts` proves the check itself: a speaker with a renamed member, one with a number as text, one that drops `paging.next`, and an entry of
  `unheard.json` that stands in the request are each found
- a test reads the imports of `PT/speaker.ts` and `PT/speaker/*.ts`: from the wire package types only
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/speaker.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S03a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`, `For TADR:` (what this speaker needs that Q41.1503 and Q41.1504 do not give)

## Out of scope

- Any state: the speaker remembers nothing. The simulated platform and `runWith` are TADS's and TADR's.

## Review

By an agent that did not see the work: change the wire in three places in the working tree (a member, a unit, an id), see the check find each, and undo it.
