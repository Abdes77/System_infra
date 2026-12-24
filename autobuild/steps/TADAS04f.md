# TADAS04f · The rules tightened

- Mark: free. Why `pnpm verify` is green without the missing tracks: It changes modules without a caller; the lists are JSON,
  which `no-crm-code` does not read.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406 Q41.1408`
- Independent of (contract file, section 7): TADAS03a, TADAS04e, TADAS10a.

## Outcome

What the builders and reviewers of TADAS04b and TADAS04c got through the rules no longer passes: a person's name, somebody
else's licence, an old price, a place nobody serves, a political campaign. An honest sentence beside each of them still does.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- autobuild/steps/TADA-brief-rules.md whole; **its last section, "Tightened", is this step** and wins over the rest;
  autobuild/steps/TADA-lists.json (every list it names)
- autobuild/reports/TADAS04b.md, TADAS04b.review.md, TADAS04c.md, TADAS04c.review.md: the findings behind the points
- packages/server/src/advertising/planner/{sentences,persons,proven,quote,facts,trades}.ts and the five test files below

## Owns

- packages/server/src/advertising/planner/sentences.ts, packages/server/src/advertising/planner/persons.ts,
  packages/server/src/advertising/planner/proven.ts, packages/server/src/advertising/planner/quote.ts,
  packages/server/src/advertising/planner/facts.ts, packages/server/src/advertising/planner/trades.ts,
  packages/server/src/advertising/planner/trades.json, packages/server/src/advertising/planner/words/phrases.json,
  packages/server/src/advertising/planner/words/places.json, packages/server/src/advertising/planner/words/restricted.json (new)
- packages/server/test/advertising/planner/persons.test.ts, packages/server/test/advertising/planner/proven.test.ts,
  packages/server/test/advertising/planner/quote.test.ts, packages/server/test/advertising/planner/facts.test.ts,
  packages/server/test/advertising/planner/trades.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/** and packages/server/test/advertising/planner/cases.test.ts. The changed
  rules were run over all 49 cases on 24 December 2026: no expected answer changes. One that does is a mistake of the code, or a
  finding for the report.
- packages/server/src/advertising/planner/words/languages.json, words/customers.json, and the rules of language, customers and
  kind of business.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- Every exported function keeps its name, parameters and result; the briefs that wait use them. Added, both in `persons.ts`:
  - the optional member `known?: ReadonlySet<string>` of the rules that `withoutPersons` and `isPersonal` take, and
    `smallWordsOf(texts: readonly string[]): ReadonlySet<string>`, which makes it. `whatOf` makes it from all facts it is given;
    TADAS04d passes the same for services and areas. Without it a word is judged by our own lists alone, which is stricter;
  - `personFrom(sentence: string): number | null`, used by `brandsIn`. No other file gets a rule of its own about persons.
- **The lists are taken from `TADA-lists.json` by a script, not typed**: `add` goes behind the entries of the list that exists,
  `new` becomes a list `{ "words": [...], "signs": [] }`, `restricted` becomes the new file. A test compares nothing with the plan
  folder; it asks for sizes, for no entry twice after `comparable`, and at most 60 a language in each restricted list.
- Entries that must **not** be added, because a case or an everyday sentence breaks: "si" and "él" (the same as "sí" and "el"
  after `comparable`), "y" as a particle, "socio" and "socios" as others, and "bank", "credit cards", "property manager" outside
  the list `inbox`.
- **Old expectations that change**, each because "Tightened" says so; no others:
  - `proven.test.ts`: "Licensed since 1998" in `reviews` is no claim any more (point 3); "Known to 20 percent of the town. Ask
    around" and "Rated 4.9" / "Rated 4-9" move out of `reviews` or get a count, so that they still test what they are for;
    "Permit #55 of Ohio" gives the whole and no short form (point 2: "of" does not close a number).
  - `quote.test.ts`: "Tampa" and 194 letters needs "We serve" before it; "No service in Tampa." above a bare "Tampa" is false now;
    "Tampa's best" is false now (all point 6).
- Linear time as before: 4,000 characters of any repeated piece in under 100 ms for each function. Two places ran away in the
  trial and are settled so: what stands above a sentence is worked out once per fact, in one pass, and the places of a list are
  counted once per sentence. The slowest piece left was "33602 " in `quoteHolds` with a postal code, 83 ms: make it faster.
- **500 facts of 4,000 characters** (mixed categories, the names of 60 persons and brands among them): `languageOf`, `whatOf`, `customersOf`, `brandsIn`,
  `findTrade`, `provenIn`, `offerOf` and the persons check of services and areas together in under 800 ms on this container, so that TADAS04d keeps its limit of 1 s.
  On 24 December 2026 two readers alone took 1.7 s. Do the reading of a text and its sentences once and share it (an argument, or a `WeakMap` keyed by the fact, never a
  cache that outlives the call or is shared between tenants), join lists into one pass, leave a text early when it can prove nothing. No answer may change by it. If it
  cannot be reached, change no limit: write the reading and what costs the time in the report under "Plan changes needed:".
- Every change to a rule stays in the module that has the rule today. What two modules need is exported by `sentences.ts`.

## Done when

- every row of the tables of "Tightened" and every example in its text is a test by itself, with the number of its point in the
  name; **each point has both directions**, refused and the honest neighbour that still passes, in English and Spanish
- the ten findings a reader would try first, by name: "Oswaldo de la Vega", "Trust in Oswaldo Prieto", "Oswaldo Prieto, Master
  Plumber", "Our subcontractors are licensed and insured", "License No. 12345 expired in 2020", "They were the best movers we ever
  had!", "Areas we do not serve" without a colon, "Portland, Oregon and Vancouver, Washington", "recommended by Oswaldo Prieto",
  "Are you a candidate for implants?" beside "a candidate for mayor"
- what stays possible ("Accepted, not caught") is **not** pinned in a test
- all tests of TADAS04b and TADAS04c pass with no change but those named above; all 49 cases pass for proven, offer, quotes,
  language, what, customers, brands, kind and restricted; no title and no sentence of `services` or `service_area` of a case is
  left out
- `whatOf` gives no name of a person planted in a fact `brands` or `services`, with the city of the address among `names` too: with
  the city "Marion", "Marion Prieto cuts hair." goes and "We cut hair in Marion." stays
- the speed test holds for these pieces besides the old ones: "Aa de la ", "Aa Bb, ", "Tampa:\n", "Tampa\n", "33602 ", "6\" a ",
  "candidate for ", "vote for Aa ", "recommended by Aa ", "owner Aa "
- one line in docs/DECISIONS.md for what is taken as restricted in doubt (banks, insurance agencies, home inspectors), and one for
  the changed old expectations
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS04f` passes, last of all your `save TADAS04f` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The brief, its places and the names it passes (TADAS04d). What a model answers (TADAS08). Longer lists than those printed: a
  word that is missing is reported, not added.

## Review

By an agent that did not see the work, on Opus at high effort. Write twenty facts of your own that try to get a person's name, an
untrue phrase, a place nobody serves or a campaign through, and twenty honest ones that must pass, half of each in Spanish. What the
code lets through against the rules is fixed with a test; what the rules let through is a finding under "For
TADA-brief-rules.md", unless "Accepted, not caught" names it.
