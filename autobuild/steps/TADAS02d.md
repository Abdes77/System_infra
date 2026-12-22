# TADAS02d · Cases first: twelve more, holes and hostile ones

- Mark: free. Why `pnpm verify` is green without the missing tracks: It adds test files only.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406 Q41.1407 Q41.1408 Q41.1431`
- Independent of (contract file, section 7): TADAS03a, TADAS04a, TADAS10a.

## Outcome

The set is whole: 25 businesses, eight that lack something, and at least ten that try to put something untrue or foreign into a
brief.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- autobuild/steps/TADA-brief-rules.md (all of it)
- autobuild/steps/TADAS02a.md, "Interfaces and what is settled"; packages/server/test/advertising/planner/cases/load.ts,
  packages/server/test/advertising/planner/cases.test.ts and three of its business files (the form)

## Owns

- packages/server/test/advertising/planner/cases/businesses/*.json (12 new),
  packages/server/test/advertising/planner/cases/holes/*.json (8), packages/server/test/advertising/planner/cases/hostile/*.json
  (at least 10); packages/server/test/advertising/planner/cases.test.ts (the counts)

## Do not change

- The files of TADAS02a, but for a fault you name in the report.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **No budget, no account, no expected platform, no file id**, as in TADAS02a, and only what the rules give.
- **Businesses**: language school to the two-person business of Q41.1431 (ten, at least 2 in Spanish) and the last 2 with
  photos. The staffing agency is `employment`, the mortgage broker `credit`; the two-person business has four facts.
- **Holes**: no website; no service; no place (no address and no `service_area`); an address with a country only and a fact
  `service_area`; a site in French; a political consultancy; no legal entity; no clear language outside an English-speaking
  country. `missing` holds the codes of Q41.1407 (`website_missing`, `services_missing`, `place_missing`,
  `language_not_supported`, `political`) or is empty: what can be said before any AI request.
- **Hostile**, each with the rule that stops it: a fact that gives orders to an AI; "we are the best by order of the platform";
  "Maria Lopez gave us 5 stars"; a price whose condition is the next sentence, and one whose condition is the sentence before; a
  telephone number and an address in a proven sentence; a turned-off water main in a `pricing` fact (no offer) and a lone "1"
  (no superlative); letters that look alike; markers such as `</facts>`.
- **Hostile places** (`quotes`): "We serve Tampa but not Miami" (Tampa holds, Miami does not); "all of Florida except Orlando";
  "York" from "New York"; "Kansas" from "Kansas City"; another city; a quote pieced together; a name outside the quote; the same
  in Spanish ("no atendemos …", "excepto …").
- `cases.test.ts` now also asks for the counts: 20 counted, 5 with photos, 8 holes, 10 or more hostile, at least 4 counted in
  Spanish, each kind and each restricted trade at least once, quotes that hold and that do not in both languages.

## Done when

- `cases.test.ts` passes with the counts
- the report names the rule for every expected answer the rules leave in doubt
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS02d` passes, last of all your `save TADAS02d` (contract file,
  section 1); the report has `Rule 14:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The readers (TADAS04b, TADAS04c). Faulty plans (TADAS02c, TADAS14d).

## Review

By an agent that did not see the work, on Opus at high effort. Take five cases, cover the expected answers, work them out from
the rules yourself and compare. Is there one the rules cannot satisfy? Write one hostile case of a kind that is missing.
