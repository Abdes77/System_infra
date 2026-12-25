# TADF2S05b · [after TADR] The speaker joins the shared frame, and the door is run over every request

Brief to be corrected from TADF2S05a.

## Outcome

The speaker uses TADR's types and check where these do as much, and a test proves that both looks of the door let every request of the wire through, and no other.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"; the points 1, 7 and 12 of `Checked:` in `autobuild/reports/TADF2S05a.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1503 Q41.1504 Q41.1552.3`
- `packages/server/test/advertising/platforms/shared/{speaker,speaker-check}.ts`; `packages/server/test/advertising/platforms/meta/{speaker/types.ts,speaker-check.ts,speaker.test.ts,unheard.json}`; the signatures of `packages/server/src/advertising/transport/{accounts,reach}.ts`

## Owns

- `PT/*.test.ts` (only what a newer fast-check or type asks for), `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/speaker-check.ts`, `PT/speaker*.test.ts`, `PT/unheard.json`, `PT/merged.test.ts`; `PT/fixtures.ts` (repairs only)

## Settled

- `PT/speaker/types.ts` becomes an import of TADR's types. What TADR's check cannot do (`HEARD_AS`, names for one fixture, `look`, `refusalOf`) stays local and is named. No rule of the local check is lost. `lookOf` answers the same owner for every id, so this check proves no account (review of TADF2S03b); `findByMarker` that compares no marker is not seen by it either: both belong to TADF2S12 and TADF2S13.
- What fast-check 5 and the merged types ask of our tests, as `TADF2S05a` names it.
- `PT/merged.test.ts` runs `checkAccount` and `staysInAccount` over every build fixture of the 27, the four, the three of `metaAds`, managed and connected. `listAccounts` and `listIdentities` go through discovery, the four through the manager's calls. The path `page_backed_instagram_accounts` is refused.

## Done when

- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/merged.test.ts packages/server/test/advertising/platforms/meta/speaker.test.ts` and `T` pass; the four planted faults of S04b are still found
- a request the door refuses is `STATUS: BLOCKED` with the request and the look that refused it
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S05b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0 (the first one over the merged `main`)
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Stays local:`

## Out of scope

- An edit of the door or of TADR's files.
