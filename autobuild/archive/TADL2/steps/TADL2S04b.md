# TADL2S04b · [free] The speaker answers

- **[free]** As TADL2S04a: the wire, its fixtures and the test-local types.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1503 Q41.1504 Q41.1513`

## Outcome

The speaker answers in LinkedIn's real form, every success and every error, so that the real wire can later be run
against the simulated platform; four planted mistakes of the wire are found by it.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/server/test/advertising/platforms/linkedin/speaker/*.ts, fixture-check.ts, speaker-types.ts; the report of
  TADL2S04a
- packages/ads-wire-linkedin/test/fixtures/**/answer*.json and error*.json; packages/ads-wire-linkedin/src/wire.ts
- packages/server/test/advertising/platforms/linkedin/cases/errors.json, cases/killed.json (which errors the runs will
  ask for)

## Owns

- packages/server/test/advertising/platforms/linkedin/speaker.ts, speaker/say.ts, speaker/errors.ts, wire-faults.ts,
  say.test.ts; the part for `say` in fixture-check.ts;
  packages/server/test/advertising/platforms/linkedin/cases/more-TADL2S04b.json when a case is missing
- packages/ads-wire-linkedin/test/fixtures/<operation>/error-*.json or answer-*.json: **new files only**, for an answer
  the cases need and no fixture has

## Do not change

- `packages/ads-wire-linkedin/src/**`; an existing fixture (the gate looks for changed and deleted ones);
  packages/server/src/advertising/platforms/linkedin/** (TADL2S06a may be at work there); existing files of
  packages/server/test/advertising/platforms/linkedin/cases/
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

This step may run beside TADL2S06a, each in its own working tree (contract, note to the session): they own different
files and do not depend on each other. Shared are only lines added at the end of docs/DECISIONS.md. The full `pnpm
verify` runs go one after the other.

## Interfaces and what is settled

- `speaker.ts` exports `linkedinSpeaker(traits?): Speaker` and passes `SAME_REQUEST` on. The import rule of S04a holds
  here too.
- `say` takes all four names of `SAME_REQUEST`. For `getObject` the value may carry, beside the `WireObject`, `linkedin:
  { word, startAt, endAt }`; then the answer has that word and schedule, else `ACTIVE`, `PAUSED` or `PENDING_DELETION`
  by `status`. TADL2S08 lets the simulated LinkedIn give it.
- Every success and every error has the form of a recorded fixture: member names and types. Errors by code, at least
  those of `cases/errors.json`: a status alone (5xx, 408), 429 for a minute and for a day, 401 as `auth` and as "lead
  access", 426, `BILLING_HOLD`, `FIELD_VALUE_TOO_LOW`, `CONDITIONAL_VALUE_TOO_LOW`, `DATE_TOO_EARLY`,
  `ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS`, a refused `DELETE`, 404. An unknown code throws.
- Traits: `uploadRedirect` (302 to another host), `batchNamesNothing` (a batch error without entries),
  `repeatCountsTwice` (results).
- The round trip compares what the wire reads back with the value that was given. What an answer cannot carry (the name
  of a Page in `listIdentities`, the landing address in a list) stands in `lost.json` as paths, by the rules of
  `unheard.json`.
- `wire-faults.ts`: four broken wires (a renamed member, a budget a hundred times too large, a dropped page of a list, a
  swapped id), made by wrapping the real operation in the test.

## Done when

- every kind of answer and error has the member names and types of a fixture; no operation is left out
- the round trip for every operation: the wire builds, the speaker hears and says, the wire reads back the value that
  was given, but for `lost.json`
- each of the four faults is found, and so are two broken speakers (a number as text in an answer, a missing operation)
- every code of `cases/errors.json` can be said, and the wire reads it as the class the case names
- `pnpm test packages/server/test/advertising/platforms/linkedin` and `pnpm test packages/ads-wire-linkedin` pass
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `For TADR:`) and the three `--only` phases pass; last, builder
  only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The simulated platform behind it (TADS's; S08). `connect.ts` and `run.ts` (TADR's).

## Review

By an agent that did not see the work, Opus, high. Compare ten answers with the vendor pages the fixtures name. Break
the wire in two ways of your own and see it found.
