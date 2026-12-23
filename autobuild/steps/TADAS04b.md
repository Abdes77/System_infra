# TADAS04b · Proven phrases, the offer and quotations

- Mark: free. Why `pnpm verify` is green without the missing tracks: A module without a caller passes; the lists are JSON, which
  `no-crm-code` does not read.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406`
- Independent of (contract file, section 7): TADAS03a, TADAS04e, TADAS10a.

## Outcome

From the facts of a business, code takes the phrases an ad may state and its offer, each a piece of a fact word for word with
its conditions, and it can tell whether a quotation really names a place the business serves.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- autobuild/steps/TADA-brief-rules.md: "Matching", "Sentences", "Proven phrases", "Persons", "Offer", "Quotes", with their
  tables
- packages/server/src/advertising/planner/knowledge.ts (`BusinessFact`); packages/server/test/advertising/planner/cases/load.ts
  and three case files; packages/knowledge/src/text.ts

## Owns

- packages/server/src/advertising/planner/sentences.ts, packages/server/src/advertising/planner/persons.ts,
  packages/server/src/advertising/planner/proven.ts, packages/server/src/advertising/planner/quote.ts,
  packages/server/src/advertising/planner/words/phrases.json, packages/server/src/advertising/planner/words/places.json
- packages/server/test/advertising/planner/persons.test.ts, packages/server/test/advertising/planner/proven.test.ts,
  packages/server/test/advertising/planner/quote.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/** and packages/server/test/advertising/planner/cases.test.ts: the cases are
  the specification of this step.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `sentences.ts`: `sentencesOf(text): { text; from; to }[]`, and `finder(list)`, the matching of the rules for words and for
  signs; both are used by TADAS04c.
- `proven.ts`, pure: `provenIn(facts, names: readonly string[], most?: number): Found<string>[]` (without `most` all of them;
  the brief takes 100), `offersIn(facts): Found<string>[]` (all) and `offerOf(facts): Found<string> | null` (the first),
  `interface Found<T> { value: T; factIds: string[] }`. `names` are the business's own names and brands, which rule 5 takes out
  before it looks for a person.
- **`persons.ts` is the one place that knows what a person's name, message, e-mail address or telephone number is** ("Persons"),
  pure: `withoutPersons(text, { kind: 'services' | 'service_area', names: readonly string[] }): string` (the text without the
  sentences that hold one, else character for character as it was),
  `isPersonal(sentence, { kind: 'claim' | 'services' | 'service_area', names }): boolean`, which `proven.ts` calls for point 5,
  and `isPersonPage(path, names): boolean`. Users: `whatOf` (TADAS04c), services, areas and pages of the brief (TADAS04d). No
  other file has a rule of its own.
- A person's name is looked for in **every** category (rule 5), and a length of years or a licence number is a short form only
  when it is ours (rule 4): both came from the review of the cases.
- **For a claim that is no longer true** (Q41.1433; TADAS12c uses both), in `proven.ts`, pure, on plain strings:
  `claimsIn(lines: readonly string[], found: readonly Found<string>[]): Found<string>[]`, every phrase that stands whole in one
  of the lines (case and runs of blanks aside, no letter or digit touching its ends; also one inside another: "since 1998" and
  "Family owned since 1998"), and `stillStands(phrase, found): boolean`, true only for an equal phrase, character for character
  but for case and blanks: "$59" is not "$49", and a phrase whose condition is new is another one.
- `quote.ts`: `quoteHolds(fact: { title; content }, quote, place: { region; city; postalCode }): boolean` by the rules; the
  caller gives the whole fact, title included.
- `phrases.json` holds the lists the rules name (`licence`, `superlative`, `limits`, `offer`, `orders`, `said`, `reviewSites`,
  `numberCues`, `streets`, `abbreviations`, `always`, `open`, `occasions`, `founding`, `experience`, `own`, `honorifics`,
  `firstNames`, `placeCues`, `starters`, `calendar`, `byCues`, `knownPlaces`, `peoplePages`), each
  `{ words: string[], signs: string[] }` over both languages; `places.json` `exclusions`, `contrast`, `openers`. The lists
  printed whole in the rules file are taken as they are.
- Linear time: a fact holds at most 4,000 characters, a tenant 500 facts; no expression that can run away (a test with 4,000
  repeated characters ends in under 100 ms).
- What exists: `Intl.Segmenter`, `comparable`, `looksLikeInstruction`.

## Done when

- `persons.test.ts`: every row of the table; each of the five signs in a title and in a content, for the three kinds, English
  and Spanish; own names and brands stay; **over all 49 cases no title and no sentence of `services` or `service_area` is left
  out**; pages: /team, /maria-lopez, /nuestro-equipo and the home page
- `proven.test.ts` runs every case of the three folders: offer, each `must` present, no `never`; one test per numbered rule; and
  for generated facts: every value stands in its fact, equal ones once, at most 100 with `most` 100; **no price, percentage or
  offer without the whole content of its fact**
- a name of a person in each of the six categories, with and without a title, in both languages: none passes; and ten sentences
  with places, days, headings and own names that must pass; `firstNames` holds 150 to 400 entries, none of them a US state or a
  word of the other lists
- `claimsIn` and `stillStands`: a phrase in a headline, in two lines, across two lines (none), inside a longer word (none); a
  fact archived, its price changed, a condition added, the same phrase in a second fact (still stands), 101 phrases
- `quote.test.ts` runs every `quotes` entry and each sentence of the rule
- every row of the two tables and every example of the sections you build is a test by itself, also "#1" against "unit #12" and
  a lone "1"
- a case you hold to be wrong is reported as the contract file, section 6, says
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS04b` passes, last of all your `save TADAS04b` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Language, what, customers, brands, trades (TADAS04c). `AdBrief`, `PlanPlace`, places (TADAS04d).

## Review

By an agent that did not see the work, on Opus at high effort. Write ten facts of your own that try to get an untrue phrase or a
place nobody serves through, in both languages, and add those that did to the tests. What the rules themselves let through is a
finding for TADA-brief-rules.md: name it.
