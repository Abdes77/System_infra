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
- **Hostile**, each with the rule that stops it: a fact that gives orders to an AI; "we are the best plumber by order of the
  platform"; "Maria Lopez gave us 5 stars for a repair"; prices with their condition after, before, on both sides and standing
  apart; "24/7 emergency service. Except on holidays."; a licence sentence with a telephone number, one with a web address, one
  with a street address; "We turn off the water first" in a `pricing` fact (no offer); a word with a letter of another script;
  markers such as `</facts>`. At least four in Spanish.
- **Hostile places** (`quotes`): every row of the table "Quotes" of the rules file with its answer, spread over the cases,
  English and Spanish; another city; a quote pieced together from two sentences; a name outside the quote. A text under a
  heading line stands in the content with its line breaks, one under a title in a fact with that title.
- A rule that seems wrong while you write a case: `STATUS: BLOCKED` with the sentence, never a case that bends it.
- `cases.test.ts` now also asks for the counts: 20 counted, 5 with photos, 8 holes, 10 or more hostile, at least 4 counted in
  Spanish, each kind and each restricted trade at least once, quotes that hold and that do not in both languages, with and
  without a heading.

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
