# TADL2S15 · [after TADM, TADR; TADI and TADC in either order] Leads and results

- **[after TADM, TADR; TADI and TADC in either order]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in
  `origin/main` and merged in here. TADI and TADC may be there or not: the step looks. **TADL2S05 corrects the names,
  files and commands below against the merged code first**; read its lines in docs/DECISIONS.md ("TADL2: names that
  differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1513 Q41.1597`

## Outcome

Leads come in once each and results go out once each with the real wire, for whichever of TADI and TADC is in `main`;
for the other the run says that it waits.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- TADR's `shared/cases/{leads,results}/`; `advertising/leads/`, `advertising/results/` as far as they exist
- packages/ads-wire-linkedin/src/{leads,results}.ts; packages/server/test/advertising/platforms/linkedin/speaker.ts

## Owns

- packages/server/test/advertising/platforms/linkedin/leads.test.ts, results.test.ts; one case in
  `shared/cases/results/` (Q41.1597)

## Do not change

- `advertising/{leads,results}/**`
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- Look whether each folder exists. Not there: print `leads: waits for TADI` or `results: waits for TADC`, pass, and
  write the line in the report; it goes into the closing message. There: the run covers every operation LinkedIn has,
  and fails when one is left out.
- TADC sends **two kinds, `qualified` and `won`**, over one rule per kind and account. A pair of LinkedIn campaign and
  rule that is not tied yet is tied by `tieConversion` **before the pair's first result**, through `callWire`.
- At most 300 results in a request; after a lost answer a result is `unsure` and never sent again; when the wire refuses
  a whole batch itself nothing leaves and each result has its answer; `batchNamesNothing` is run.
- Leads every 10 minutes; the same id at two times is two leads; a form of another tenant; a list that breaks off.
- Only hashed identifiers and click ids in what the speaker hears.

## Done when

- for each of the two tracks: its cases pass, or its line is printed
- `casesFor('TADL2S15')` pass as far as the tracks are there; the rest is listed
- a result of tenant B or a rule that is not ours is never sent or taken
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the gate's `scope`, `report` (`Rule 14:`, `Leads:`, `Results:`) and the three `--only` phases pass; last, builder
  only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Which results are sent and with what consent (TADC).

## Review

By an agent that did not see the work, Opus, high. Send one result twice. Find a plain e-mail address or phone number in
a request.
