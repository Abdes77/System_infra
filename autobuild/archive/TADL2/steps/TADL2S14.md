# TADL2S14 · [after TADM, TADR] Pace, errors, size, kills, switching off

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1510 Q41.1514 Q41.1515 Q41.1516 Q41.1517
  Q41.1589 Q41.1599`

## Outcome

Nothing is made twice or lost when processes die; the number of accounts LinkedIn's pace carries is measured; LinkedIn
can be switched off three ways.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- autobuild/SPEC.md, B4 (the estimate); `tools/kpi/ads-bindings.mjs`
- packages/server/test/advertising/platforms/linkedin/cases/{killed,errors}.json

## Owns

- packages/server/test/advertising/platforms/linkedin/kills.test.ts, errors.test.ts, switches.test.ts;
  autobuild/kpi.json and docs/KPI_LOG.md through the tool

## Do not change

- a limit, a pace, a KPI target
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- KAD29 with `SIGKILL` at each point, both tables of Q41.1589 among them; it also counts **groups active at LinkedIn
  without a counted item: 0**.
- KAD30 prints requests per account and day by kind, with and without lead forms, beside our estimate (51 reading, 144
  leads, 6 changes; 3,400 and about 1,150 accounts). Below 1,000 the KPI fails: fewer requests, never a shorter test.
  Below 5,000: the line `TADL2-3` (S20).
- One case per error class and code of `errors.json`; `perObjectRate('linkedin', …)` is null for all; 426 is `invalid`,
  and TADS's breaker stops what raises.
- KAD31 and KAD43 as in the spec. The commands run one after another, alone in the container.

## Done when

- KAD29, KAD30, KAD31 and KAD43 pass; the numbers are in autobuild/kpi.json and docs/KPI_LOG.md with the seed
- `casesFor('TADL2S14')` pass
- ten polls with a 401 "lead access": the account stays `active` and a pause goes out; the same after ten ties with a
  401
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the gate's `scope`, `report` (`Rule 14:`, `KAD30:`, `Seeds:`) and the three `--only` phases pass; last, builder only,
  the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The default of the capacity setting (S20).

## Review

By an agent that did not see the work, Opus, high. Kill it at a point the run does not have. Work out the number of
accounts yourself from the printed requests.
