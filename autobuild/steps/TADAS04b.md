# TADAS04b · Proven phrases, the offer and quotations

- Mark: free. Why `pnpm verify` is green without the missing tracks: A module without a caller passes; the lists are JSON, which
  `no-crm-code` does not read.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406`
- Independent of (contract file, section 7): TADAS03a, TADAS10a.

## Outcome

From the facts of a business, code takes the phrases an ad may state and its offer, each a piece of a fact word for word with
its conditions, and it can tell whether a quotation really names a place the business serves.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- autobuild/steps/TADA-brief-rules.md: "Matching", "Sentences", "Proven phrases", "Offer", "Quotes", with their tables
- packages/server/src/advertising/planner/knowledge.ts (`BusinessFact`); packages/server/test/advertising/planner/cases/load.ts
  and three case files; packages/knowledge/src/text.ts

## Owns

- packages/server/src/advertising/planner/sentences.ts, packages/server/src/advertising/planner/proven.ts,
  packages/server/src/advertising/planner/quote.ts, packages/server/src/advertising/planner/words/phrases.json,
  packages/server/src/advertising/planner/words/places.json
- packages/server/test/advertising/planner/proven.test.ts, packages/server/test/advertising/planner/quote.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/** and packages/server/test/advertising/planner/cases.test.ts: the cases are
  the specification of this step.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `sentences.ts`: `sentencesOf(text): { text; from; to }[]`, and `finder(list)`, the matching of the rules for words and for
  signs; both are used by TADAS04c.
- `proven.ts`, pure: `provenIn(facts, names: readonly string[]): Found<string>[]`, `offerOf(facts): Found<string> | null`,
  `interface Found<T> { value: T; factIds: string[] }`. `names` are the business's own names and brands, which rule 5 lets stand
  in a review.
- `quote.ts`: `quoteHolds(fact: { title; content }, quote, place: { region; city; postalCode }): boolean` by the rules; the
  caller gives the whole fact, title included.
- `phrases.json` holds the lists the rules name (`licence`, `superlative`, `limits`, `offer`, `orders`, `said`, `reviewSites`,
  `numberCues`, `streets`, `abbreviations`, `cues`), each `{ words: string[], signs: string[] }` over both languages;
  `places.json` `exclusions`, `contrast`, `openers`. The lists printed whole in the rules file are taken as they are.
- Linear time: a fact holds at most 4,000 characters, a tenant 500 facts; no expression that can run away (a test with 4,000
  repeated characters ends in under 100 ms).
- What exists: `Intl.Segmenter`, `comparable`, `looksLikeInstruction`.

## Done when

- `proven.test.ts` runs every case of the three folders: offer, each `must` present, no `never`; one test per numbered rule; and
  for generated facts: every value stands in its fact, at most 100, equal ones once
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
