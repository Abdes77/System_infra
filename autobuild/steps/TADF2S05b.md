# TADF2S05b · [after TADR] The speaker joins the shared frame

Brief to be corrected from TADF2S05a.

## Outcome

The speaker uses TADR's types and check where these do as much, and is handed over in the form its frame asks for. The door still takes every request it took in TADF2S04g.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"; the points 1, 7 and 12 of `Checked:` in `autobuild/reports/TADF2S05a.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1503 Q41.1504 Q41.1552.3`
- `packages/server/test/advertising/platforms/shared/{speaker,speaker-check}.ts`; `packages/server/test/advertising/platforms/meta/{speaker/types.ts,speaker-check.ts,speaker.test.ts,unheard.json}`; the signatures of `packages/server/src/advertising/transport/{accounts,reach}.ts`

## Owns

- `PT/*.test.ts` (only what a newer fast-check or type asks for), `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/speaker-check.ts`, `PT/speaker*.test.ts`, `PT/unheard.json`, `PT/kit.ts` (hands over `entry`, the speaker, its lists and our planted faults, in the form S05a found, TADR's names for the operations beside the wire included, `<object>.<name>`; `entry` is a stand-in until TADF2S08 makes the real one; the rule of the United States is not in it), `PT/merged.test.ts` (only when the door has changed, by S05a, point 12); `PT/fixtures.ts` (repairs only)
- `packages/ads-wire-meta/src/{by-country,index}.ts`, `packages/ads-wire-meta/test/{by-country,entry}.test.ts`, `PT/by-country.test.ts` (only to take `splitByCountry` out)

## Settled

- `PT/speaker/types.ts` becomes an import of TADR's types. What TADR's check cannot do (`HEARD_AS`, names for one fixture, `look`, `refusalOf`) stays local and is named, `subscribedAs` of our `look` (TADF2S04h: whose id the entries of `subscribed_apps` carry) among it. No rule of the local check is lost. `lookOf` answers the same owner for every id, so this check proves no account (review of TADF2S03b); `findByMarker` that compares no marker is not seen by it either: both belong to TADF2S12 and TADF2S13.
- **`splitByCountry` leaves the wire** once `platform-fees/by-country.ts` of TADS stands in `main` (S05a, point 10): one definition, in the core, which trusts no sum of a binding. With it go `MetaDaySpend`, the export and the tests of the sum; `readSpendByCountry`, `COUNTRY_IS_SERVED` and the list of countries stay. When TADS's is not there, ours stays and the report says so.
- What fast-check 5 and the merged types ask of our tests, as `TADF2S05a` names it.
- `PT/merged.test.ts` (TADF2S04g) passes as it is over the newly merged door.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S05b.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S05b <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`, `Stays local:`
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/merged.test.ts packages/server/test/advertising/platforms/meta/speaker.test.ts` and `T` pass; the four planted faults of S04b are still found
- a request the door refuses is `STATUS: BLOCKED` with the request and the look that refused it
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S05b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0 (over the newly merged `main`)

## Out of scope

- An edit of the door or of TADR's files.
