# TADL2S04a · [free] The speaker hears

- **[free]** It needs the wire with its seven extras (S03) and the two types `Heard` and `Speaker`, which Q41.1503
  quotes. TADR's file with them is not in `main`, so this step holds them in a test-local file, `speaker-types.ts`;
  TADL2S05 replaces it.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1503 Q41.1504`

## Outcome

Test code reads every real request of the wire, for all 28 operations and the seven extras, back into what was asked,
and refuses what LinkedIn would refuse as malformed. A mistake of the wire is found by it, not repeated.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/ads-wire-linkedin/test/fixtures/**/build*.json (the source of every form),
  packages/ads-wire-linkedin/test/fixtures.ts
- packages/ads-wire-linkedin/src/wire.ts and the types of src/extras.ts; docs/research/advertising-wire-linkedin.md as
  far as a form is unclear
- packages/server/test/advertising/platforms/linkedin/cases.ts

## Owns

- packages/server/test/advertising/platforms/linkedin/speaker-types.ts, speaker/restli.ts, speaker/hear.ts,
  unheard.json, changed.json, alike.json, fixture-check.ts, hear.test.ts;
  packages/server/test/advertising/platforms/linkedin/cases/more-TADL2S04a.json when a case is missing

## Do not change

- `packages/ads-wire-linkedin/**`, packages/server/src/advertising/platforms/linkedin/** (TADL2S06a may be at work
  there), `packages/server/package.json`, existing files of packages/server/test/advertising/platforms/linkedin/cases/
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

This step may run beside TADL2S06a, each in its own working tree (contract, note to the session): they own different
files and do not depend on each other. Shared are only lines added at the end of docs/DECISIONS.md. The full `pnpm
verify` runs go one after the other.

## Interfaces and what is settled

- `speaker-types.ts`: `Heard` and `Speaker` word for word as Q41.1503 quotes them; `Json` as the server's tests have it.
  Header line: "Until TADR is in main; TADL2S05 replaces this file by platforms/shared/speaker.ts".
- `speaker/hear.ts` exports `hear: Speaker['hear']` and `SAME_REQUEST`. Nothing below `speaker/` imports more than
  **types** from `@erp/ads-wire-linkedin`; a test reads the imports. It has its own reading of Rest.li (`List(…)`,
  `(a:b)`, URNs), of money texts and of days. `hear` throws for what LinkedIn refuses as malformed: a wrong method or
  header for the path, a member no page has, a missing required one, a budget with too many decimals, an end not after
  the start, a token in the body.
- **Two pairs of requests are the same bytes** and no speaker can tell them apart (settled here; the spec does not say
  it): `readState` and `getObject` of a group or LinkedIn campaign; `manager.findAccounts` and `listAccounts`. `hear`
  gives `getObject` and `listAccounts`; `SAME_REQUEST = { readState: 'getObject', 'manager.findAccounts': 'listAccounts'
  }`, and the check hears those fixtures under the second name.
- **What is heard equals the fixture's `input`, but for three lists** (settled here: some inputs do not reach the
  request as they are, and "heard as its own input" cannot hold for them):
  - `unheard.json`: `{ "<operation>": ["<path>", …] }`, members the wire takes and never sends. A path goes into objects
    and lists: `marker`, `parentId`, `targeting.places[].label`, `results[].clickIds.gclid`. The check removes them from
    the input before it compares, and fails for a path whose value does stand in the request.
  - `changed.json`: `{ "<operation>": [{ "path", "rule", "reason" }] }`, members that arrive changed: the window of
    `readFigures` that the wire cuts (`to` of `build.json`), and `email` and `phone` of `sendResults`, which arrive as
    SHA-256 of the normalised text. `rule` is a name of a short closed list in `fixture-check.ts`. **The check computes
    the expected value itself** from the fixture's input, with Node's `crypto` and its own day arithmetic: never with
    the wire's code, never with the speaker's, and never by copying it from the request. An unknown rule, or an entry
    that changes nothing in any fixture, fails.
  - `alike.json`: values the wire writes alike and that come back as the first of their group, each with a reason: goals
    `visits`, `calls`, `sales`; bids that give the same three fields; the calls to action without a button of their own.
- `fixture-check.ts`: these rules for any speaker and folder, in one function with a part for `hear` and room for the
  part for `say` (S04b), so that S05 can put TADR's `speaker-check.ts` in its place.

## Done when

- every `build*` fixture of the 28 and the seven is heard as its input, but for the three lists; no operation and no
  fixture is left out
- three broken readers are found (a dropped member, a number as text, a kinder refusal), and so are four broken lists: a
  path of `unheard.json` that is sent, an entry of `changed.json` that changes nothing, a wrong expected value, an
  unknown rule
- a malformed request of each kind above makes `hear` throw
- `EXTRAS` of `cases.ts` equals the names of `linkedinAds`
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the report says what TADR's frame must know of `SAME_REQUEST` and the three lists (`For TADR:`)
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `For TADR:`) and the three `--only` phases pass; last, builder
  only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Answers, errors, traits, round trips, the broken wires (S04b).

## Review

By an agent that did not see the work, Opus, high. Is it kinder than LinkedIn? Take ten forms from the vendor pages the
fixtures name and compare. Ask of each entry of the three lists whether it hides a mistake of the wire.
