# TADL2S20 · [after TADM, TADR] Documents

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1518 Q41.1514 Q41.1599`

## Outcome

Whoever runs, extends or checks LinkedIn finds how it works, what is unconfirmed, what protects the money and what to do
when it fails.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- autobuild/reports/TADL2S*.md (lines `Provides:`, `KAD30:`, `Deviations:`, `Skipped:`)
- docs/ARCHITECTURE.md, the section of the LinkedIn wire; docs/HOWTO.md "Move the LinkedIn wire to a new monthly
  version" and "Add a platform binding"
- autobuild/SPEC.md: "Lines this track adds to lists another track keeps" (its `docs/HUMAN_TODO.md` paragraph), "Not
  verified"

## Owns

- added sections or lines in docs/{ARCHITECTURE,HOWTO,RUNBOOK,BUILD_REPORT,DECISIONS,THREAT_MODEL,HUMAN_TODO}.md
- the row `linkedin` in `advertising/capacity/defaults.ts`

## Do not change

- what other tracks wrote, but for the lines named below
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- `docs/ARCHITECTURE.md`: "Binding: linkedin" (order of requests, the exception, what is unconfirmed, what protects the
  money, why there is no hard limit). The wire's section gets the seven extras and `KAD14 extras 7 of 7`.
- `docs/HOWTO.md`, moving the wire to a new version: the extras and `live.json` are part of it.
- `docs/RUNBOOK.md`: LinkedIn refuses; the version ends on 16 November 2027; more tenants than the pace carries, with
  the number of KAD30.
- `docs/HUMAN_TODO.md`: `TADL2-1`, `TADL2-2`, `TADL2-3` with the text of the spec (`TADL2-4` stands since S01);
  41-TADL-1 gets "run by TADL2-1".
- `capacity/defaults.ts`: LinkedIn's row becomes the number KAD30 measured, instead of 1,150.
- Lines for `autobuild/UI_DEFERRED.md` (the two screens of the spec) go into the report.

The screens of part 41 have tracks of their own (TADU1 to TADU5): write no row to `autobuild/UI_DEFERRED.md`; the report says under "For the screens" what a customer must be shown
for LinkedIn (the spec's "Screens for later").

## Done when

- every document of Q41.1518 has its part; no line of another track was lost (`git diff` shows additions, but for the
  named lines)
- the default equals the number in autobuild/kpi.json
- `pnpm test packages/server/test/advertising/platforms/linkedin`, `pnpm test packages/server/test/advertising/capacity`
  and `node tools/verify.mjs --only check` pass
- the gate's `scope`, `report` (`For UI_DEFERRED:`) and the three `--only` phases pass; last, builder only, the full
  `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Code, but for the one row.

## Review

By an agent that did not see the work, Opus, high. Take ten statements and find each in the code.
