# TADAS04b · What the facts say

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: A module without a caller passes; the lists are JSON, which `no-crm-code` does not read.
- Requirements: Q41.1405, Q41.1406. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406`
- Independent of (may be built beside; contract file, section 7): TADAS04c, TADAS03a, TADAS09a, TADAS10a.

## Outcome

From the facts of a business, code reads its language, what it does, whom it serves, its offer, its brands and the phrases an ad
may state, each a piece of a fact word for word with the fact it came from; and it can tell whether a quotation really stands in
a fact.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/steps/TADA-brief-rules.md (all but "Kind of business")
- packages/server/src/advertising/planner/knowledge.ts (`BusinessFact`); packages/server/test/advertising/planner/cases/load.ts
  and three case files; packages/knowledge/src/text.ts

## Owns

- packages/server/src/advertising/planner/facts.ts, packages/server/src/advertising/planner/quote.ts,
  packages/server/src/advertising/planner/words/*.json
- packages/server/test/advertising/planner/facts.test.ts, packages/server/test/advertising/planner/quote.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/** and packages/server/test/advertising/planner/cases.test.ts: the cases are
  the specification of this step.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `facts.ts`, pure: `languageOf(facts): 'en' | 'es' | 'other' | null`; `whatOf(facts): Found<string> | null`;
  `customersOf(facts, language: 'en' | 'es'): Found<string> | null`; `offerOf(facts): Found<string> | null`;
  `provenIn(facts): Found<string>[]`; `brandsIn(facts, names: readonly string[]): string[]`;
  `interface Found<T> { value: T; factIds: string[] }`. The functions pick their categories themselves.
- `quote.ts`: `quoteHolds(text, quote, names)` by the rules.
- Lists in `packages/server/src/advertising/planner/words/{languages,phrases,customers}.json`, own words, no copied list. A test
  proves the three language lists are 60 words each and share none.
- No type of `@erp/ads` is needed: the brief (TADAS04d) turns these answers into `AdBrief`. The country rule for an unclear
  language is the brief's too.
- Linear time: a fact holds at most 4,000 characters, a tenant 500 facts; no expression that can run away (a test with 4,000
  repeated characters ends in under 100 ms).
- What exists: `Intl.Segmenter`, `comparable`, `looksLikeInstruction`.

## Done when

- `facts.test.ts` runs every case of the three folders: language, customers, offer, brands, each `must` present, no `never`; and
  for generated facts: every value stands in its fact, at most 100, equal ones once
- `quote.test.ts` runs every `quotes` entry and the edge cases of the rules
- a case you hold to be wrong is reported as the contract file, section 6, says
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/facts.test.ts packages/server/test/advertising/planner/quote.test.ts
  packages/server/test/advertising/planner/imports.test.ts`, `node autobuild/steps/tada-checks.mjs free`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS04b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- Kind of business (TADAS04c). `AdBrief`, `PlanPlace`, places (TADAS04d).

## Review

By an agent that did not see the work, on Opus at high effort. Write ten facts of your own that try to get an untrue phrase
through (a negation far away, a condition in the next sentence, a customer's words) and add those that did to the tests. A
reviewer does not run the full `pnpm verify`.
