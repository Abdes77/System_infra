# TADF2S03c · [free] The speaker: pictures, videos and the extras

## Outcome

The speaker understands uploads, the state of a video, the two European names and the hidden Instagram account, and answers them.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1504 Q41.1544 Q41.1550`
- `docs/research/advertising-wire-meta.md`, sections `uploadImage`, `uploadVideo`, `videoState`
- the fixtures of the eight operations below `packages/ads-wire-meta/test/fixtures/` (`uploadImage`, `uploadVideo`, `videoState`,
  `readDsaDefaults`, `setDsaDefaults`, `readPageInstagram`, `createPageInstagram`, `createAdOnInstagram`), with the pages they name
- `packages/server/test/advertising/platforms/meta/`: `speaker.ts`, `speaker/*.ts`, `speaker-check.ts`, `unheard.json`, `speaker.test.ts`

## Owns

- `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/unheard.json`, `PT/speaker-check.ts`, `PT/speaker.test.ts`, `PT/speaker-media.test.ts`

## Do not change

- `PT/cases/**`, `PT/fields.json`, `PT/fixtures.ts`; the wire package. The check may gain rules, never lose one.

## Interfaces

`PT/speaker/media.ts` and `PT/speaker/extras.ts`.

**Settled**

- `Heard.input` is JSON, so bytes are heard as `{ "$bytes": "<base64>" }`, the form of the fixtures. The mime type is heard from the ending of
  the name (Meta gets no other word for it); an ending the wire added is a `HEARD_AS` entry.
- A body over 6,291,456 bytes throws, as Meta's door would; the largest picture of Q41.1550, 2 (4,718,000 bytes) with a name of 100
  characters passes. That is a test, because the spec's number was worked out by hand.
- `videoState` is said as `running`, `ready` or `failed` in Meta's words (`processing`, `ready`, `error`).
- `setDsaDefaults` with one name, or with two empty ones, throws: Meta would take the pair of empty names and delete both.
- `createAdOnInstagram` is told from `createAd` by `instagram_user_id`; all else is the reading of S03b, used again.

## Done when

- the eight operations pass the check for all their fixtures; `OPEN` has 13 names left
- `speaker-media.test.ts`: the largest picture; one byte pattern through wire and speaker and back; the five rules above
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/speaker.test.ts
  packages/server/test/advertising/platforms/meta/speaker-media.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S03c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`, `For TADR:`

## Out of scope

- When a video is asked again or uploaded twice (S09a).
