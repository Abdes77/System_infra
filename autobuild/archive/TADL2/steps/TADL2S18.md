# TADL2S18 · [after TADM, TADR] Fable review 1: isolation

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1509 Q41.1596 Q41.1598 Q41.1594 Q41.1597`

## Outcome

It is known whether one tenant can reach another tenant's account, Page, object, picture, rule or lead through this
binding, and what was found is repaired.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- the files that choose ids:
  packages/server/src/advertising/platforms/linkedin/{next-step,create,pictures,change,pages}.ts;
  packages/ads-wire-linkedin/src/{extras,run,drafts,tie,images,identities,manager}.ts, account-of.ts
- `transport/{reach,request}.ts` with the entries of S09
- packages/server/test/advertising/platforms/linkedin/cases/attacks.json and attacks.test.ts, last

## Owns

- a failing test for each finding, and its repair in the track's own files

## Do not change

- "the whole diff": only what is named here
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- **Two agents.** First a reader on Fable, high, that did not see the work: it reads what "Read" names and only writes
  `autobuild/reports/TADL2S18.fable.md`; it changes no code. Then the builder of this step, Opus, high: it proves each
  finding with a test and repairs it (contract section 4).
- The question of the reading, and no other: can one tenant reach another tenant's account, identity, object or lead
  through this binding? The Page and the member of Q41.1598; `deleteDraft`; pictures; ties; S09's entries.
- Each finding: MUST or SHOULD, file and line, the way in. The builder's test fails before the repair; a finding it
  cannot prove is written down with the reason. A finding in another track's file goes to the chain session.

Also read the tests of the door as they stand after S09 (`autobuild/reports/TADL2S09.fable.md`, `.review.md`, `.fable2.md`).

## Done when

- the report has `Read:` (every file), `Findings:` (or "none") and what was repaired
- each repaired finding has its test
- `pnpm test packages/server/test/advertising/platforms/linkedin` and `pnpm test
  packages/server/test/advertising/transport` pass
- the gate's `scope`, `report` (`Read:`, `Findings:`, `Read by:`) and the three `--only` phases pass; last, builder
  only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Money (S19).

## Review

By an agent that did not see the work. Opus, high, another agent: read only what this step changed.
