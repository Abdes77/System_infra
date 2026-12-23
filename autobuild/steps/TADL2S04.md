# TADL2S04 · [free] The speaker

- **[free]** It needs the wire with its seven extras (S03) and the two types `Heard` and `Speaker`, which Q41.1503
  quotes. TADR's file with them is not in `main`, so this step holds them in a test-local file, `speaker-types.ts`;
  TADL2S05 replaces it.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1503 Q41.1504 Q41.1513`

## Outcome

Test code reads LinkedIn's real requests and answers in LinkedIn's real form, for all 28 operations and the seven
extras, so that the real wire can later be run against the simulated platform. A mistake of the wire is found by it, not
repeated.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/ads-wire-linkedin/test/fixtures/** (the source of every form; read by path, folder by folder),
  packages/ads-wire-linkedin/test/fixtures.ts
- packages/ads-wire-linkedin/src/wire.ts and the types of src/extras.ts; docs/research/advertising-wire-linkedin.md as
  far as a form is unclear
- packages/server/test/advertising/platforms/linkedin/cases.ts, cases/errors.json, cases/killed.json (which errors the
  runs will ask for)

## Owns

- packages/server/test/advertising/platforms/linkedin/speaker-types.ts, speaker.ts (split it:
  `speaker/{hear,say,errors}.ts` when it passes 400 lines), unheard.json, alike.json, fixture-check.ts, wire-faults.ts,
  speaker.test.ts
- packages/ads-wire-linkedin/test/fixtures/<operation>/error-*.json or answer-*.json: new files only, for an answer the
  cases need and no fixture has

## Do not change

- `packages/ads-wire-linkedin/src/**`, existing fixtures, packages/server/src/advertising/platforms/linkedin/**
  (TADL2S06a may be at work there), `packages/server/package.json`
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

This step may run beside TADL2S06a: they own different files and do not depend on each other. Shared are only lines
added at the end of docs/DECISIONS.md. The full `pnpm verify` runs of the two go one after the other.

## Interfaces and what is settled

- `speaker-types.ts`: `Heard` and `Speaker` word for word as Q41.1503 quotes them; `Json` as the server's tests have it.
  Header line: "Until TADR is in main; TADL2S05 replaces this file by platforms/shared/speaker.ts".
- `linkedinSpeaker(traits?): Speaker`. `speaker.ts` imports **types only** from `@erp/ads-wire-linkedin`; a test reads
  its imports. It has its own reading of Rest.li (`List(…)`, `(a:b)`, URNs), of money texts and of days. `hear` throws
  for what LinkedIn refuses as malformed: a wrong method or header for the path, a member no page has, a missing
  required one, a budget with too many decimals, an end not after the start, a token in the body.
- **Two pairs of requests are the same bytes** and no speaker can tell them apart (settled here; the spec does not say
  it): `readState` and `getObject` of a group or LinkedIn campaign; `manager.findAccounts` and `listAccounts`. `hear`
  gives `getObject` and `listAccounts`; `speaker.ts` exports `SAME_REQUEST = { readState: 'getObject',
  'manager.findAccounts': 'listAccounts' }`, and the check hears those fixtures under the second name. `say` takes all
  four names. For `getObject` the value may carry, beside the `WireObject`, `linkedin: { word, startAt, endAt }`; then
  the answer has that word and schedule, else `ACTIVE`, `PAUSED` or `PENDING_DELETION` by `status`. TADL2S08 lets the
  simulated LinkedIn give it.
- `unheard.json`: `{ "<operation>": ["<member>", …] }`, inputs the wire takes and never sends (the marker of
  `findByMarker`, `parentId` of `getObject`, `requestId`, …). The check fails for a name on it that does stand in the
  request.
- `alike.json` (own addition): values the wire writes alike and that come back as the first of their group, each with a
  reason: goals `visits`, `calls`, `sales`; bids that give the same three fields; the calls to action without a button
  of their own. Nothing else may differ between a fixture's input and what is heard.
- `say`: every success and every error in the form of a recorded fixture. Errors by code, at least those of
  `cases/errors.json`: a status alone (5xx, 408), 429 for a minute and for a day, 401 as `auth` and as "lead access",
  426, `BILLING_HOLD`, `FIELD_VALUE_TOO_LOW`, `CONDITIONAL_VALUE_TOO_LOW`, `DATE_TOO_EARLY`,
  `ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS`, a refused `DELETE`, 404. Traits: `uploadRedirect` (302 to
  another host), `batchNamesNothing` (a batch error without entries), `repeatCountsTwice` (results). An unknown code
  throws.
- `fixture-check.ts`: the rules of Q41.1504 for any speaker and folder, in one function, so that S05 can put TADR's
  `speaker-check.ts` in its place.
- `wire-faults.ts`: four broken wires (a renamed member, a budget a hundred times too large, a dropped page of a list, a
  swapped id), made by wrapping the real operation in the test.
- `packages/server/tsconfig.json` covers `src` only, so no gate type-checks these files: contract section 3, "Types in
  tests".

## Done when

- every `build*` fixture of the 28 and the seven is heard as its own input, but for `unheard.json` and `alike.json`;
  every kind of answer and error has the member names and types of a fixture; no operation and no fixture is left out
- the round trip for every operation: the wire builds, the speaker hears and says, the wire reads back the value that
  was given
- each of the four faults is found, and so are five broken speakers (a dropped member, a number as text, a kinder
  refusal, a name on `unheard.json` that is sent, a missing operation)
- `EXTRAS` of `cases.ts` equals the names of `linkedinAds`
- `pnpm test packages/server/test/advertising/platforms/linkedin` and `pnpm test packages/ads-wire-linkedin` pass
- the report says what TADR's frame must know of `SAME_REQUEST` and `alike.json` (`For TADR:`)
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `For TADR:`) and the three `--only` phases pass; last, builder
  only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The simulated platform behind it (TADS's; S08). `connect.ts` and `run.ts` (TADR's).

## Review

By an agent that did not see the work, Opus, high. Is it kinder than LinkedIn? Take ten forms from the vendor pages the
fixtures name and compare. Break the wire in two ways of your own and see it found.
