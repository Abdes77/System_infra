# TADL2S21 · [after TADM, TADR] Licences and acceptance

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1513 Q41.1516`

## Outcome

Every number of the track is measured on the finished code, the full `pnpm verify` is green, and the message to the
chain session is written.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- autobuild/SPEC.md: A3, A4 ("The ready message"), "**Deploy:**"
- autobuild/reports/TADL2S13.md, S14, S15, S17 (numbers and waits)

## Owns

- autobuild/kpi.json, docs/KPI_LOG.md, docs/BUILD_REPORT.md (our readings)

## Do not change

- any code: a failure is reported, not repaired here
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- One command at a time, alone in the container. KAD26 to KAD31 and KAD43 again with a new seed; KAD14; KAD2, KAD3 and
  KAD17 in full, because S07 and S08 edited files of TADS and TADM's simulated side; K1, K2, K6. K4 is not run: no
  migration.
- The report holds the text of the "ready" message: head commit; the "Deploy:" line of the spec; "leads:" and "results:"
  (S15); the output of `clean`, which must be empty; what is not verified; Fable reviews owed.

## Done when

- every check of the plan for this step exits 0
- each KPI has its reading against its target in docs/BUILD_REPORT.md
- the report has the lines `Deploy:`, `Leads and results:`, `Deleted files:`, `Fable owed:`
- the gate's `scope`, `report` (`Deploy:`, `Leads and results:`, `Deleted files:`, `Fable owed:`) and the three `--only`
  phases pass; last, builder only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0
  in <s> s`

## Out of scope

- Repairs, merging.
