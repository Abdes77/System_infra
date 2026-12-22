# TADAS04d · The brief and its places

- Mark: after TADK, TADS and TADW. It does not start before TADK, TADS, TADW are in `origin/main` and `main` is merged in here.
  Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins over this brief. Run
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw` before anything else: when it fails, change nothing and report
  `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1405, Q41.1406, Q41.1408. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406 Q41.1408`
- Independent of (may be built beside; contract file, section 7): TADAS07a.

## Outcome

From what the platform knows, without asking anybody, a tenant has an `AdBrief` in which every value says where it came from,
and places that are proven by quotation.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- packages/server/src/advertising/planner/{knowledge,facts,quote,trades}.ts (exports and comments); packages/ads/src/model.ts
  (`PlanPlace`, `Goal`, `Category`)
- packages/records/src/store/entities.ts lines 15 to 120; packages/server/src/custom-domains.ts lines 295 to 330;
  packages/server/src/inbox/ai/settings.ts lines 155 to 170, 335 and 380, and who reads the settings row in
  packages/server/src/inbox/
- packages/server/test/advertising/planner/cases/load.ts

## Owns

- packages/server/src/advertising/planner/brief.ts, packages/server/src/advertising/planner/places.ts
- packages/server/test/advertising/planner/brief.test.ts, packages/server/test/advertising/planner/places.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**; the free modules of packages/server/src/advertising/planner/ beyond an
  additive change you name.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `brief.ts`: `AdBrief` of Q41.1405 word for word, and `gatherBrief(db, { values, areas?, now }): Promise<GatheredBrief>` with
  `GatheredBrief` `{ brief: AdBrief; facts: Record<string, string[]>; kind: BusinessKind; language: 'en' | 'es' | 'other' |
  null; services: { n; title; text; factId }[]; pages: { n; path; url }[]; areaFacts: { n; text; factId }[]; hash: string }`.
  `facts` holds the ids behind each value, for staff; `hash` is over what may change a plan, not over ids or order.
- `values` (what staff set) always wins, member by member; then `advertiserDetails(db)` when TADM is in `main` (Q41.1409); then
  the table of Q41.1405.
- Language unclear (null): `en` when the default entity's country is US, GB, IE, CA, AU or NZ. `other` stays not supported, also
  in the US: an advertisement in English for a French site would mislead (one DECISIONS line).
- `goal`: `leads`, or `sales` for `BusinessKind` `shop`.
- Name and address: the default entity, else `platform.tenants.name` through the way the server already reads it; `domains` are
  TADS's matter.
- `places.ts`, pure: `placesFrom({ address, country, areaFacts, areas, restricted })`: areas are what the AI answered (Q41.1415,
  member `areas`); each passes only by `quoteHolds`; rules of Q41.1406 for a city without region, a restricted trade, a bare
  country, at most 100, equal ones once. No answer yet: the address alone.
- A compile-time test proves that `RestrictedTrade` fits `Category` and that the rest of the kernel's types are imported, not
  written again.
- Nothing is read from records; no name, address or message of a person enters (a test plants all three in the CRM and in
  reviews).

## Done when

- `brief.test.ts`: every business and hole gives the expected values with their sources; staff's value wins and a null gives it
  back; the same facts in another order give the same `hash`; no request to a model is made
- `places.test.ts`: the `quotes` cases as areas; restricted and bare country; 101 places
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/brief.test.ts packages/server/test/advertising/planner/places.test.ts
  packages/server/test/advertising/planner/imports.test.ts`, `node autobuild/steps/tada-checks.mjs needs tadk tads tadw`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS04d` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- What is missing (TADAS05). Asking the AI for areas (TADAS08).

## Review

By an agent that did not see the work, on Opus at high effort. Try to get a place into the brief that no fact names, and a
private word into any member. A reviewer does not run the full `pnpm verify`.
