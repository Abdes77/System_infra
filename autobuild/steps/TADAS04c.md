# TADAS04c · Language, services, customers, brands and trades

- Mark: free. Why `pnpm verify` is green without the missing tracks: A module without a caller passes; the lists are JSON, which
  `no-crm-code` does not read.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1408`
- Independent of (contract file, section 7): TADAS03a, TADAS04e, TADAS10a.

## Outcome

Code reads the language of a business, what it does, whom it serves and its brands, and says what kind of business it is and
whether its trade is restricted, showing which word decided.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- autobuild/steps/TADA-brief-rules.md: "Matching", "Language", "Customers", "What, brands", "Kind of business"
- packages/server/src/advertising/planner/{knowledge,sentences,persons,proven}.ts (types and helpers);
  packages/server/test/advertising/planner/cases/load.ts and four case files (roofing, staffing agency, online shop, the
  political hole)

## Owns

- packages/server/src/advertising/planner/facts.ts, packages/server/src/advertising/planner/words/languages.json,
  packages/server/src/advertising/planner/words/customers.json, packages/server/src/advertising/planner/trades.json,
  packages/server/src/advertising/planner/trades.ts
- packages/server/test/advertising/planner/facts.test.ts, packages/server/test/advertising/planner/trades.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/** and packages/server/test/advertising/planner/cases.test.ts: the cases are
  the specification of this step. packages/server/src/advertising/planner/{sentences,persons,proven,quote}.ts.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `facts.ts`, pure: `languageOf(facts): 'en' | 'es' | 'other' | null`;
  `whatOf(facts, names: readonly string[]): Found<string> | null`, over texts that went through `withoutPersons` (TADAS04b),
  with the names and `brandsIn` of the business; `customersOf(facts, language: 'en' | 'es'): Found<string> | null`;
  `brandsIn(facts, names: readonly string[]): string[]`. The functions pick their categories themselves.
- `languages.json`: the three lists of the language rule, 60 words each, none in two lists (a test); `customers.json`: the table
  of the rules file as it stands.
- The country rule for an unclear language is the brief's (TADAS04d), not this step's.
- Not restricted, though a word is near (cases ask for it): "$0 down", "monthly payments", "pagar en 6 partes" are no `credit`,
  "the house you already own" and "homeowners" no `housing`.
- `trades.json`: `{ urgent, firms, shop, housing, employment, credit, political }`, each `{ en: string[], es: string[] }`, 15 to
  60 entries a language, our own words.
- `trades.ts`, pure: `findTrade(input: { facts: readonly BusinessFact[]; inboxTrade: string | null }): TradeFound`; `TradeFound`
  is `{ kind: BusinessKind; restricted: RestrictedTrade[]; hits: { list; word; factId: string | null }[] }`. `BusinessKind` is
  `'urgent' | 'firms' | 'shop' | 'other'`. `RestrictedTrade` is taken from the keys of the file, not written as a type named
  like the kernel's; TADAS04d proves that it fits the kernel's `Category`. `restricted` in the order housing, employment,
  credit, political; `hits` at most 20, for staff.
- What restricted means for targeting is not here (TADAS04d, TADAS08, TADAS09c).
- Linear time, as TADAS04b; build each lookup once.

## Done when

- `facts.test.ts` runs every case of the three folders: language, `whatOf` against `what.starts` and `what.holds`, customers,
  brands; the cut at 2,000 characters; a name, an e-mail address and a telephone number in a title and in a content of
  `services`, each gone from `what` while the rest stays; own brand stays; nothing left: null
- `trades.test.ts` runs every case (`kind`, `restricted`), each point of the rules, both languages, and shows that "home", "we
  are hiring" and "campaign signs" restrict nothing
- the trade lists: no entry twice, no entry in two of `urgent`, `firms`, `shop`
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS04c` passes, last of all your `save TADAS04c` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Held trades of managed accounts (TADM). The order of platforms per kind (TADAS06).

## Review

By an agent that did not see the work, on Opus at high effort. Name ten real trades per restricted category from memory, in both
languages, and see that each is found; and ten harmless trades that must not be. Can a name of a person reach `customers`?
