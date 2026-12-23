# TADAS04e · Place names in English

- Mark: free. Why `pnpm verify` is green without the missing tracks: A module without a caller passes; the list is JSON, which
  `no-crm-code` does not read.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1406`
- Independent of (contract file, section 7): TADAS03a, TADAS04b, TADAS04c, TADAS10a.

## Outcome

A place that was read as "Nueva York", "Filadelfia" or "FL" gets the English name platforms look for, and one whose English name
we do not know for certain gets none.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- autobuild/steps/TADA-brief-rules.md: "Matching", "Places in English"
- packages/knowledge/src/text.ts (`comparable`)

## Owns

- packages/server/src/advertising/planner/place-names.ts, packages/server/src/advertising/planner/words/place-names.json;
  packages/server/test/advertising/planner/place-names.test.ts

## Do not change

- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `englishPlace(place: { country: string; region: string | null; city: string | null; postalCode: string | null }): { region:
  string | null; city: string | null; postalCode: string | null } | null`, pure, by "Places in English" of the rules file. Null:
  we do not know. It never makes a place more exact or another one: a member that was null stays null, a postal code is never
  touched.
- `place-names.json`: `{ [country]: { regions: { [english]: string[] }, cities: { [english]: string[] } } }`, the other written
  forms behind each English name (Spanish, the postal letters of a region); an English name without another form has an empty
  list. US: the 50 states and DC with their two letters, all complete, and the cities whose Spanish name differs. CA: its
  provinces with their letters, complete. MX and ES: all regions, and the 60 largest cities, also where both names are equal. No
  other country.
- From your own knowledge, no download; the short report says how the lists were checked against each other. No file is copied.
- The name in the **fact** stays the proof (`quoteHolds`, TADAS04b): it is asked with the name as it stands there. This function
  comes after it (TADAS04d).

## Done when

- `place-names.test.ts`: every row of the table of the rules; every state by its letters, its English and its Spanish name; a
  form that stands for two names of one kind in a country is refused; a name that is unknown in each of the countries; every
  place the cases expect (`expected.place`, `quotes` that hold) gives a name or a stated null
- no form twice within a kind and country, but those the test names as ambiguous
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS04e` passes, last of all your `save TADAS04e` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Whether a fact names the place (TADAS04b). Finding it at a platform (TADS).

## Review

By an agent that did not see the work, on Opus at high effort. Look for a pair that is wrong or not certain: take it out. Is
there a Spanish name that is another place's English name (Valencia, Córdoba, Guadalupe)?
