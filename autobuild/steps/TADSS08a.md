# TADSS08a · Simulated platform: frame, Google

- Mark: needs TADK and TADH. Exactly: `createSimPlatform` of `@erp/ads/simulate`; `setFakeWire`, `SendAnswer`, the checks in
  `transport/accounts.ts` and `request.ts`; the requests of `test/advertising/transport/requests.ts` as examples. Read what TADSS01
  wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1190. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1190`

## Outcome

Tests can run the whole server against a platform that spends as much as it may, loses answers, lags, and behaves like Google,
without any real wire.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/ads/src/simulate/index.ts and world.ts
- packages/server/src/advertising/wire.ts, binding.ts, transport/{fake,accounts,request}.ts; the lines of TADSS01 on what passes the
  door
- docs/ARCHITECTURE.md: "Wire: Meta"; packages/ads-wire-meta/src/notes.ts; for Google packages/ads-wire-google/src/notes.ts (`WIRE_NOTES`) and its section in docs/ARCHITECTURE.md

## Owns

- packages/server/test/advertising/sim/{wire,platform,world,fates,google}.ts, sim/{frame,google}.test.ts

## Do not change

- No file of a real wire is imported.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `sim/wire.ts`: `simWire(platform, traits): AdsWire`, one request per operation to that platform's real host with the operation as
  JSON, naming the account where the door's second look reads it. `sim/platform.ts`: `startSim({ seed, greed, accounts, fates,
  traits })` sets the fake, reads the request, keeps names, markers, review, end days and bodies, and lets `createSimPlatform` do
  all spending. It exposes `requests`, `spent` (the truth, for tests only) and `person(…)` (a person changes something by hand).
- Fates per request, by count, operation or seed: `answered`, `refused` (each error class), `lost_before`, `lost_after`, `slow`
  (over 15 s of the set clock).
- Traits are switchable. Google: opaque ids `<campaign>~<budget>~<kind>` that change with the budget's owner; one request for ad
  group and ad of Performance Max (`joins`); an empty first page with a cursor; `invalid` after a harmless read, also for its own
  refusals (`gender_not_supported`, `keyword_not_supported`, `currency_not_valid`, `lead_form_not_supported`, `phone_not_supported`,
  interest targets on Demand Gen).
- `sim/world.ts`: a tenant with accounts, rows, features and the clock, for all later tests. `startWorld()` gives each test **file**
  a scratch database of its own (contract section 4) with the row of `platform.ads_test_clock`, so that simulated days, failures and
  stops of one file never reach another.
- For Part A (`autobuild/steps/TADS-part-a.md`): at Google a swapped budget seen by a read; at every platform a person's copy of a
  campaign, marker included, that shows up at once or 20 minutes late, and `paced` after any step.

**Replan of 25 December 2026** (it wins over the lines above):

- Two traits for every platform: **places outside the plan** (a share of the spending is served in another country, with the platform's
  fee on top, which `spent` never holds and a separate `billed` does) and **an answer in the wrong currency digits** (the wire refuses
  it, class `invalid`). TADSS14, 18c, 22c and 22d use them.
- Google refuses with `text_not_valid` and `amount_too_small` as well; `gender_not_supported` is never sent. Wrong digits: on a change its build throws a `TypeError` without a `WireError` as cause, on a read the answer is of class `unknown`. It bills in units (JOD, TND 0.01, RSD 1) and reads a budget back rounded down.
- Each account has a live counter beside its figures, and a trait lets it start anew (contract section 12).

## Done when

- both new traits, on and off; `billed` less `spent` is the fee to the last minor unit
- `frame.test.ts`: every fate; the same seed gives the same requests; a swapped account id is refused by the door, not by the
  simulator; the truth equals `createSimPlatform`'s
- `google.test.ts`: one test per trait, on and off
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sim/frame.test.ts
  packages/server/test/advertising/sim/google.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS08a` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Meta, Microsoft, TikTok, LinkedIn (TADSS08c); product code.

## Review

By an agent that did not see the work, on Opus at high effort. Where is the simulator kinder than the platform's notes say? Make it
as hard. A reviewer does not run the full `pnpm verify` (contract section 1).
