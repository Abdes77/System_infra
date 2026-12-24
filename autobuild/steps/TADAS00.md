# TADAS00 · The free half together

- Mark: free. Why `pnpm verify` is green without the missing tracks: It joins what the free steps already proved.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1401 Q41.1404 Q41.1432`
- Independent of (contract file, section 7): none.

## Outcome

What could be built without the missing tracks works together on the database for every invented business, is proven for
isolation, and is written down, so that another session can go on from the documents alone.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- the reports by one command: `grep -nE -A8 "^[-*\` ]*(STATUS|Provides|Deviations|Changed after):" autobuild/reports/TADAS*.md`
- packages/records/src/store/entities.ts lines 15 to 130 and 160 to 230 (how an entity is read and made); the head comments of
  packages/server/src/advertising/planner/*.ts; docs/ARCHITECTURE.md: the last sections, for the form
- "Interfaces and what is settled" of autobuild/steps/TADAS{04d,05,08,09b,10c,10d}.md; "Tightened" in
  autobuild/steps/TADA-brief-rules.md (built by TADAS04f), with what it accepts

## Owns

- packages/server/test/advertising/planner/free-half.test.ts; files of the free steps, to mend a seam at its cause
- docs/ARCHITECTURE.md: a new last section `## Advertising: the planner (track TADA)`: tables, who writes them, the lock order,
  the life of a run, how facts are read, what waits

## Do not change

- packages/server/test/advertising/planner/cases/**; briefs and plan: name what no longer fits under `Plan changes needed:`.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `free-half.test.ts`: for each of the 25 businesses a tenant with its facts, source, pages and entity in the database;
  `readBusiness` gives the case's facts back; the readers give the expected answers from the database as from the file; a run is
  opened, taken and carried through three stages with those answers in `work`, and ended together with a change of the state
  row. Two tenants with the same trade at once: neither's text appears in the other's.
- Split the 25 over several tests, so that each ends in under 5 s.
- `free-half.test.ts` calls the readers as TADAS04d will: `names` with the city of the address for `whatOf` and for services,
  without it elsewhere, and `known` from `smallWordsOf`. One more tenant holds the planted names of "Tightened" (points 4 and 5)
  and none comes out of a reader.
- Two functions that do the same become one.
- **After this step the run pauses, and no later step's full run covers what a reviewer changes here.** When the review changed
  code, the orchestrator runs `save TADAS00` once more, puts its line into the report, commits and pushes both files, and then
  pauses.

## Three rules put right here (added 24 December 2026, from the review of TADAS04f)

This step owns them, in `trades.ts`, `quote.ts` and their lists. Each gets a test in both directions, English and Spanish where both exist. No
expected answer of a case changes. They win over "Tightened" in TADA-brief-rules.md. Every other finding of that review stays as "possible still": name it under
`Plan changes needed:`, add no further word to a list.

1. **Candidacy, missed.** `candidacies` also holds "candidato al", "candidata al", "candidatos al", "candidatas al". "Candidato al senado." is `political`; "Candidata al
   tratamiento de implantes." is not.
2. **Candidacy, false alarm** (a false hit ends the run of an honest business):
   - An entry of `offices` counts only when no further noun leans on it: directly behind it stands the end of the sentence, punctuation, or one of "of", "in", "for", "and", "de", "del", "en", "por", "y". So
     "Candidate for office cleaning?" and "Find a candidate for office manager." are not political; "a candidate for mayor", "Candidate for city council of Tampa" are.
   - A sentence that also holds one of "role", "roles", "job", "jobs", "position", "positions", "hire", "hiring", "recruit", "staffing", "puesto", "puestos", "empleo", "empleos", "contratar", "vacante", "vacantes" is about
     work: no candidacy ("We find candidates for President and CEO roles."). `employment` is judged as before. An entry of `votes` other than "paid for by" keeps its effect in such a sentence.
   - "paid for by" (and its Spanish form, when the list has one) counts only when the same sentence also holds "committee", "campaign", "friends of", "PAC", "for" directly before an entry of `offices`, "comité", "campaña" or
     "amigos de". "Services paid for by Medicare." is not political; "Paid for by Friends of Prieto" and "Paid for by Prieto for Mayor" are.
   - "for Mayor Park", "for Governor events": covered by the first point, because a word leans on the office.
3. **Origin read as a place served.** A sentence that holds an entry of `serves` is never a bare list: only names behind the first entry of `serves` hold. "Family from Miami, we serve Tampa." proves Tampa and not
   Miami; "Familia de Miami, atendemos Tampa." the same. "Tampa, Brandon, Riverview" stays a bare list. What is lost ("Tampa: we serve it all") is a safe loss.

The reviewer of this step tries ten honest sentences and ten dishonest ones against each of the three.

## Done when

- `free-half.test.ts` passes, and every other test of the folder; the three rules put right have their tests
- `pnpm kpi:k1 --gate` passes
- the report has `Plan changes needed:` (brief by brief, or none) and `Merge notes:` (each shared list we added to, and how to
  join it with TADS, TADH and TADW)
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS00` passes, last of all your `save TADAS00` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Plan changes needed:`, `Merge notes:` and the line
  `Verify: exit 0 in <s> s`

## Out of scope

- Merging `main`; anything that needs a missing track.

## Review

By an agent that did not see the work, on Opus at high effort. Read the free half as one piece for tenant isolation, and compare
three waiting briefs with what was built.
