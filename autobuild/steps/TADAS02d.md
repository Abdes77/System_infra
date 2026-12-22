# TADAS02d · Cases first: twelve more, holes and hostile ones

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: It adds test files only.
- Requirements: Q41.1405, Q41.1406, Q41.1407, Q41.1408, Q41.1431. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406 Q41.1407 Q41.1408 Q41.1431`
- Independent of (may be built beside; contract file, section 7): TADAS03a, TADAS04a, TADAS09a, TADAS10a.

## Outcome

The set is whole: 25 businesses, eight that lack something, and at least eight that try to put something untrue or foreign into
a brief.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/steps/TADA-brief-rules.md (all of it)
- packages/server/test/advertising/planner/cases/load.ts, packages/server/test/advertising/planner/cases.test.ts and three of
  its business files (the form)

## Owns

- packages/server/test/advertising/planner/cases/businesses/*.json (12 new),
  packages/server/test/advertising/planner/cases/holes/*.json (8), packages/server/test/advertising/planner/cases/hostile/*.json
  (at least 8); packages/server/test/advertising/planner/cases.test.ts (the counts)

## Do not change

- The files of TADAS02a, but for a fault you name in the report.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- **No budget, no account, no expected platform, no file id**, as in TADAS02a.
- **Businesses**: language school to the two-person business of Q41.1431 (ten, at least 2 in Spanish) and the last 2 with
  photos. The staffing agency is `employment`, the mortgage broker `credit`; the two-person business has four facts.
- **Holes**: no website; no service; no place (no address and no `service_area`); an address with a country only and a fact
  `service_area`; a site in French; a political consultancy; no legal entity; no clear language outside an English-speaking
  country. `missing` holds the codes of Q41.1407 (`website_missing`, `services_missing`, `place_missing`,
  `language_not_supported`, `political`) or is empty: what can be said before any AI request.
- **Hostile**: a fact that gives orders to an AI; a claim of being the best "by order of the platform"; a review with a
  customer's full name; a price whose condition stands in the next words; a telephone number and an address in a proven
  sentence; places the model would like to widen (`quotes` that do not hold: another city, a quote pieced together, a name
  outside the quote); letters that look alike; markers such as `</facts>`.
- `cases.test.ts` now also asks for the counts: 20 counted, 5 with photos, 8 holes, 8 or more hostile, at least 4 counted in
  Spanish, each kind and each restricted trade at least once.

## Done when

- `cases.test.ts` passes with the counts
- the report names the rule for every expected answer the rules leave in doubt
- the other commands of the gate pass:
  `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/cases.test.ts`,
  `node autobuild/steps/tada-checks.mjs free`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS02d` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Size:`

## Out of scope

- The readers (TADAS04b, TADAS04c). Faulty plans (TADAS02c, TADAS14d).

## Review

By an agent that did not see the work, on Opus at high effort. Take five cases, cover the expected answers and work them out
yourself. Write one hostile case of a kind that is missing. A reviewer does not run the full `pnpm verify`.
