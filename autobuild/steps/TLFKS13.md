# TLFKS13 · Fixed part of the letter, stop page, caller text; the hash and its pinned file

## Outcome

The texts that the law asks for stand in one place, in sv, fi, nb, fr and en, and one hash per country and channel says exactly what a lawyer approved. A changed letter of these texts fails a test before it can close a country unnoticed.

## Read

- docs/design/part-39.md sections 4.5 ("What"), 5 ("The approval"), 6.3, 9.4, 9.5; autobuild/SPEC.md Q39.106, Q39.112 (`finishLetter`), Q39.113
- packages/finder/src/types.ts (`FixedPart`, `StopFacts`, `StopPage`, `CallerFacts`, `LawRow`); src/law.ts; src/internal/{hash,canonical,languages}.ts

## Owns

- packages/finder/src/fixed.ts, src/internal/rule.ts, src/data/fixed-texts.json, src/data/rule-hashes.json, and test/{fixed,rule-hash}-run.ts, test/{fixed,rule-hash}.test.ts, test/{fixed,rule-hash}.node.test.ts

## Interfaces

- `fixed-texts.json`: per language three groups, `letter`, `stopPage`, `caller`, with places like `{legalName}`; every language has the same keys and the same places. `fixedTexts(language: FinderLanguage)` gives a copy of its groups (TLFZ prints them for the lawyer).
  - `letter`: one line per duty. `who`: who writes, by legal name. `postal_address`. `where_found`: why they get this and on which page and day the address was found; that we write because the business may be served by the offer. `stop_link`: that one press stops all letters, and that the page says which data we have and which rights they have (GDPR Articles 14 and 21). `is_advertising`: that this is an advertisement.
  - `stopPage`: title; who wrote; which data, from where, when; why we may (legitimate interest, direct marketing); the rights (see, correct, erase, object) and how to complain to the authority; button; thanks. And a general text for when the approach is no longer known.
  - `caller`: who you call for, where the number is from, that a "no" is entered as `stop` at once.
  - Plain words, no promise, nothing about complaints being watched. Mark in the report that nobody has read the texts as a lawyer: item 39-1.
- `fixedLanguageOf(country: string, wanted: string): FinderLanguage`: `wanted` when it is one of the country's languages (`languagesOf`), else the country's first, else `en`. Reason (decided in the plan): a plan has one language and several countries, and the hash of a country covers only that country's languages, so the fixed part must be in one of them even when the letter is not.
- `finishLetter(draft: LetterDraft, duties: Duty[], fixed: FixedPart): { subject: string; text: string }`: the paragraphs, an empty line, `-- ` is **not** used (mail programs hide what follows), then one line per duty in the order of the type `Duty`, whatever order `duties` has. Throws a TypeError when a duty has no text, a value it needs is blank or holds a line break, `stopUrl` or `found.url` is no web address, `found.on` no real day, a duty is unknown, `duties` lacks one of the four that always hold, or `fixed.language` is not one of the country's. Values go in as they are, once: a `{legalName}` inside a value is not replaced again.
- `stopPage(facts: StopFacts | null, language: FinderLanguage): StopPage` (null: the general text, `data` empty). `callerText(language: FinderLanguage, facts: CallerFacts): string[]`.
- `ruleHash(country: string, channel: FinderChannel): string` = `hashOfRule(...)` of `src/internal/rule.ts`: `fnv1a128Hex(canonicalJson({ row, texts }))`; `row`: `lawRowOf` as it is, sources and days included, or null; `texts`: for each of the country's languages `letter` and `stopPage`, and for `call` also `caller`. `hashOfRule(row, texts)` takes both as arguments so that tests can change one letter.
- `rule-hashes.json`: `{ "SE:email": "…", … }` for exactly the open rows of `LAW` at this time, sorted. When it does not match, the test's message holds the new value and says: "The approved text or rule of <country> <channel> changed. On every system this country is closed until a lawyer has approved the new text (HUMAN_TODO 39-1). If that is meant, put the new hash into src/data/rule-hashes.json and a line into docs/DECISIONS.md." Add this step's own line for the first hashes.

## Rules of this track

- The gate of this step is the list under "Done when", not the full `pnpm verify` (that is TLFKS14's). Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- Do not change `packages/finder/src/types.ts`, `src/index.ts`, `test/gate.mjs` (frozen), nor `src/internal/**` that TLFKS01 wrote, except to repair a fault, which the report then names.

## Done when

- `node packages/finder/test/gate.mjs fixed fixed.node rule-hash rule-hash.node law law.node` exits 0: each duty in each language; every throw; the same keys and places in all languages; a value with `{`, `$&` and `<`; `stopPage` with and without facts; one changed letter in each group, one changed source day, one changed duty changes the hash of the countries concerned and of no other; a change of `caller` moves `call` and not `email`; a pinned file with one wrong, one missing and one surplus line fails with the message
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

The page's HTML and the approval itself (TLFG). `checkLetter` (TLFKS12b). `List-Unsubscribe` headers (TLFE).
