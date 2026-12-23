STATUS: DONE

TADAS04c, "[free] Language, services, customers, brands and trades".

## Done when

Test files are in `packages/server/test/advertising/planner/`. In the builder's own checkout: `pnpm test packages/server/test/advertising/planner`: `Test Files 9 passed (9)`, `Tests 1710 passed (1710)`; `node autobuild/steps/tada-checks.mjs tests <facts, trades and imports.test.ts>`: `Tests 210 passed (210)`, `tada-checks tests: ok`; `free` and `scope`: ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. Those runs were made before the fixes of the TADAS04b review were joined in; the full run below was made with them, in the main checkout.

- `facts.test.ts` runs every case of the three folders (language, `what` against `what.starts` and `what.holds`, customers, brands); the cut at 2,000 characters; a name, an e-mail address and a telephone number in a title and in a content of `services`, each gone from `what` while the rest stays; own name, city and brands stay; nothing left: null; the three language lists of 60 words with none in two; the customer table.
- `trades.test.ts` runs every case (`kind`, `restricted`), each point of the rules, both languages, and shows that "home", "we are hiring", "campaign signs" and the payment and owner phrases of the brief restrict nothing.
- The trade lists: 15 to 60 entries a language, no entry twice, none in two of `urgent`, `firms`, `shop` (`trades.test.ts`).
- Gate commands: `save TADAS04c` was run by the orchestrator in the main checkout (`tada-checks save: ok`); `report` and `verified` are run right after this file is written.

Verify: exit 0 in 1512 s (1561 test files, 61071 tests)

No code changed after that run.

Size: 290 lines of code + 365 lines of tests, and about 730 lines of word lists in JSON.

Rule 14: nothing new. `comparable` of `@erp/knowledge` and `finder`, `read`, `sentencesOf` and `withoutPersons` of TADAS04b are reused. No package was searched for, added or copied: the word lists are our own, as the brief asks.

Provides:

- `facts.ts`: `languageOf(facts): FactLanguage | null`, `whatOf(facts, names): Found<string> | null`, `customersOf(facts, 'en' | 'es'): Found<string> | null`, `brandsIn(facts, names): string[]`, type `FactLanguage`.
- `trades.ts`: `findTrade({ facts, inboxTrade }): TradeFound`, types `BusinessKind`, `RestrictedTrade`, `TradeHit`, `TradeFound`.

Deviations: the choices made are the four `TADAS04c` lines of `docs/DECISIONS.md`. `hits` holds each different word of a list once, one of every list that decided first, and of the kinds only the list that decided.

Skipped: none. The step has no live check.

Plan changes needed:

1. "candidate for" is in the political list because the rules print it. A `services` text such as "Are you a candidate for implants?" (a dentist) therefore reads as political, which ends the run. This looks like a defect of the rule in `autobuild/steps/TADA-brief-rules.md`; narrowing it to "candidate for office", "candidate for city council" and the like is a change to the rules file.
2. A person's name in a `brands` fact ("recommended by Oswaldo Prieto") is taken as a brand, as the brand rule is written. It is then also kept in `what`, because brands are covered before the person check. `customers` can never hold a name.
3. `whatOf(facts, names)` needs the city of the address among `names`, because the signature has no other place for it: the brief of TADAS04d must pass it.
