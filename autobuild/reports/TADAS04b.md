STATUS: DONE

TADAS04b, "[free] Proven phrases, the offer and quotations".

## Done when

All test files are in `packages/server/test/advertising/planner/`. `node autobuild/steps/tada-checks.mjs tests <persons, proven, quote and imports.test.ts>`: `Test Files 4 passed (4)`, `Tests 1452 passed (1452)`, `tada-checks tests: ok`. That run, and the three `--only` phases below, were made in the builder's own checkout; the nine files here are byte for byte the same (`cmp`). The full run was made here, by the orchestrator.

- `persons.test.ts`: every row of the table; the five signs, alone and inside a longer text, for the three kinds, English and Spanish; own names and brands stay; over all 49 cases no title and no sentence of `services` or `service_area` is left out; pages, with /team, /maria-lopez, /nuestro-equipo and the home page.
- `proven.test.ts`: every case of the three folders (offer, each `must` present, no `never`); tests per numbered rule; 3,000 generated facts: every value stands in its fact, equal ones once, at most 100 with `most` 100, no price, percentage or offer without the whole content of its fact.
- Names of persons, ten sentences in both languages with and without a title, in each of the six categories: none passes. Ten sentences with places, days, headings and own names pass. `firstNames` holds 300 entries, none a US state or a word of another list.
- `claimsIn` and `stillStands`: a headline, two lines, across two lines, inside a longer word; a fact archived, its price changed, a condition added, the same phrase in a second fact, 101 phrases.
- `quote.test.ts`: every `quotes` entry of the cases and each sentence of the rule.
- Every row of the two tables is a test by itself, also "#1" against "unit #12" and a lone "1".
- No case is held to be wrong.
- Linear time: 4,000 repeated characters took under 30 ms in every variant measured. The tests take the best of three runs against the 100 ms limit. A tenant at its limits (500 facts of 4,000 characters, 60 names) took about 2.5 s in `provenIn`.
- Gate commands: `free` and `scope` pass here (`tada-checks free: ok`, `tada-checks scope: ok`); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` ended with exit 0. `report` and `verified` are run right after this file is written.

Verify: exit 0 in 1513 s (1559 test files, 60848 tests)

This run was made by the orchestrator in the main checkout, because a full run needs the container alone. No code changed after it.

Size: 1041 lines of code + 1247 lines of tests, and 1124 lines of word lists. Over the guideline of 770: four modules, and a test for each row, example and list entry.

Rule 14: sentences are cut by Node's `Intl.Segmenter`; `comparable` and `looksLikeInstruction` come from `@erp/knowledge`. The installed `libphonenumber-js` was considered and not used: it wants a country, which a fact does not have, and it was judged, not tried, that it would miss short local numbers. Nothing was searched on npm or GitHub, no package was added, no file was copied; the word lists are our own.

Provides:

- `sentences.ts`: `sentencesOf(text): Sentence[]` (`{ text, from, to }`; `to` is behind the full stop, `text` is without it), `finder(list): (text: string | Text) => Hit[]`, `holder(list): (text) => boolean`, `read(raw): Text`, `literal(pieces, flags): RegExp | null`, `numbersIn(raw): NumberIn[]`, `isQuestion`, `isHeading`, `LINE_BREAK`, `NUMBER_CUES`, types `WordList`, `Word`, `Text`, `Hit`.
- `persons.ts`: `withoutPersons(text, { kind: 'services' | 'service_area', names }): string`, `isPersonal(text, { kind: 'claim' | 'services' | 'service_area', names, review? }): boolean`, `isPersonPage(path, names): boolean`, `quotedIn(text)`, `holdsInvisible(text)`.
- `proven.ts`: `Found<T>`, `provenIn(facts, names, most?): Found<string>[]`, `offersIn(facts, names?): Found<string>[]`, `offerOf(facts, names?): Found<string> | null`, `claimsIn(lines, found): Found<string>[]`, `stillStands(phrase, found): boolean`, `holdsTwoScripts(text)`.
- `quote.ts`: `quoteHolds(fact: { title, content }, quote, place: QuotedPlace): boolean`, `QuotedPlace`.
- For TADAS04d: the caller puts the city of the address into `names` for `services`. A title that could hold several sentences is asked with `isPersonal`, because a title counts as one sentence.

Deviations: the first six are also in `docs/DECISIONS.md`.

1. `isPersonal` has an optional `review`, and `offersIn` and `offerOf` an optional `names`: the settled signatures have no place for either.
2. A sentence is not cut after "Mr.", "Mrs.", "Ms." or an initial, which `abbreviations` lacks: else "Quince was happy, 5 stars" would pass.
3. The middle sentences of a quotation that runs over several sentences count as a person's words.
4. Two phrases are equal when `comparable` and their signs are: by `comparable` alone "10% off" is "$10 off".
5. "our … are" before a run of licence words counts only at the beginning of a clause.
6. A place name of two letters must be in capitals, else "In Tampa" would prove Indiana.
7. "Number", "número" and "núm" behind a licence cue are read like "No".
8. A question mark anywhere in a sentence makes it a question.
9. An invisible character or a word in two scripts in the title or the heading refuses a quotation too, and so does such a word in the quotation or its sentence.
10. "Oakland, Park" does not prove the city "Oakland Park".
11. `fast-check` is not installed in `packages/server`; the generated tests use a fixed seed.

Skipped: none. The step has no live check.

Plan changes needed: no brief of a later step has to change. The points below are findings for `autobuild/steps/TADA-brief-rules.md`: what its rules let through when read as they are written. They were found with hostile facts of the builder's own, mostly English. They are neither fixed nor pinned in a test, because the lists are closed ("reported, not added").

- Short forms that are not true of the business:
  - "Our subcontractors are licensed and insured" and "Next year we are licensed and insured" both give "licensed and insured".
  - "License No. 555 of our supplier" and "License No. 12345 expired in 2020" both give the bare number.
- Conditions and negations missing in `limits`: neither, nor, nobody, hardly, soon, used to, ended, expired, revoked; ni, tampoco, terminada, venció. Titles such as "Old prices", "Prices of our competitors" and "Black Friday" are not caught either.
- Persons:
  - "Trust in Oswaldo Prieto, 5 stars" passes, because "in" is a cue of place.
  - "Oswaldo Prieto Cuts Hair From $49" and the `services` title "Oswaldo Prieto, Master Plumber" pass as headings.
  - "Oswaldo Prieto" alone passes in `service_area`.
  - "April Jones" passes (a calendar word), and so do names in small letters and a single uncommon name.
- Words of customers without quotation marks in `reviews`: "They were the best movers we ever had!"
- Addresses: "1420 Broadway" and "12 main street" pass.
- Places nobody serves, exclusions missed:
  - "Areas we do not serve" as a line without a colon.
  - A neutral heading below an excluding one.
  - "We stopped serving Miami", "dropped", "too far", "nobody", "everyone but Miami", "rather than", "plan to"; "dejamos de", "tampoco", "queda lejos".
- Places wrongly read:
  - "Our supplier is in Miami", "30 miles from Tampa", "Mobile teams come to your home" (Mobile), "We have 33602 customers" (a postal code).
  - "Portland, Oregon and Vancouver, Washington" proves Portland in Washington.
- True things lost, which is safe but costs:
  - "License No. CFC-1428": the word behind "No." holds no digit, so "No" is a condition for the whole fact.
  - "in St. Petersburg since 1998" is read as a street, because of `St`.
  - "Tampa 33602" does not prove the postal code alone.
