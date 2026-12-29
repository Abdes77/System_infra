# TADL2S17 · [after TADM, TADR] Break it

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1508 Q41.1509 Q41.1588 Q41.1589 Q41.1590`

## Outcome

Every attack case of the track runs, KAD27 is 0, and the attacks a fresh reader thought of are tests.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/server/src/advertising/platforms/linkedin/**,
  packages/ads-wire-linkedin/src/{run,drafts,tie,images,identities,group-budget}.ts; `transport/{reach,request}.ts`;
  packages/server/test/advertising/platforms/linkedin/cases/attacks.json

## Owns

- packages/server/test/advertising/platforms/linkedin/attacks.test.ts,
  packages/server/test/advertising/platforms/linkedin/cases/attacks.json (more cases); repairs in the track's own files,
  each with a test that failed before

## Do not change

- other tracks' code (`BLOCKED` or a finding)
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- First write at least fifteen attacks of your own without reading the tests: five on whose object it is, five on money,
  five on order and kills. Then compare with the cases and add what is missing.
- Q41.1509 for every operation of the wire and each extra: account swapped in input, built request and answer; objects
  of tenant B under one manager and under one sign-in. **Both looks of the door run over every request.**
- `cases --all`: every case of the track is asked for by a test.

## Done when

- KAD27 passes
- `node autobuild/steps/tadl2-checks.mjs cases --all` passes
- the report lists the attacks tried, and what each showed
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the gate's `scope`, `report` (`Attacks:`, `Repaired:`) and the three `--only` phases pass; last, builder only, the
  full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- New features.

## Review

By an agent that did not see the work, Opus, high. Were the attacks real, or did the test set up a world in which they
cannot work?
