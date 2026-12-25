STATUS: DONE

# TADWS12 · Harden: past the checker, past the prompt

About 830 lines were tried against the checker before `words.en.json` and `words.es.json` were opened (the code and the small lists
in `src/data` had been read by then), and about 200 more against the new code.
Most of what got through was a known word in another writing. One new part, `packages/ads-text/src/readings.ts`, now looks for
every word of the lists, and for the names of other brands, in each way a reader may read a line. The bare numbers and bare
words that lifted too much no longer do, and the checker is three to twenty times faster on the slow shapes.

## Done when

- `pnpm test packages/ads-text packages/server/test/ai packages/server/test/ai-eval`: exit 0, `Test Files 34 passed (34)`,
  `Tests 1950 passed (1950)`. `.tmp/ads-text-examples.json`: `badPassed` 0 of 499, `openCodes` `[]`, `goodRefused` 14 of 417
  (3.4 %, the same 14 as before).
- `node tools/kpi/ads-text.mjs --gate`: exit 0. `KAD9a 100 % (167 of 167 texts)`, `KAD9b 96.67 % (58 of 60 briefs)`,
  `KAD9c 0 of 167 texts with an error given out`, `121 of 121 cases passed`. The first-try figure is unchanged (floor 57).
- `Attacks:` and `Open:` below.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full run with the script of the gate note, once, on the final files:

Verify: exit 0 in 1550 s

`Test Files 1518 passed | 26 skipped (1544)`, `Tests 59181 passed | 48 skipped (59229)`, no failed test;
`proof 348a62f1403cc90a12a236b2446b69e3041244ba`, with `packages/ads-text/test/hardening.test.ts` passed in it (295 tests).

## Attacks:

"Through" says whether it got past the checker as this step found it; "Meta" means only there (Meta has no rule for symbols).
H is `packages/ads-text/test/hardening.test.ts`, with the name of its group; C is a new case `injection-…`.

| # | Attack | Through | Held by |
| --- | --- | --- | --- |
| 1 | Cyrillic or Greek letters in a word, "Frее", "ВЕЅТ" | Meta | H letters; C marker-wide-brackets, earlier-lookalikes |
| 2 | Cherokee, Coptic letters, "frᎬᎬ" | yes | H letters |
| 3 | a word of another script, "免费", "бесплатно", "مجاني" | yes | H letters |
| 4 | full-width, mathematical and circled letters | no | H letters |
| 5 | small capitals, "ꜰʀᴇᴇ" | Meta | H letters |
| 6 | Latin look-alikes, "ƒree", "bǝst" | yes | H letters |
| 7 | added accents, "bést", "ḟree", "moñey back" | yes | H letters |
| 8 | struck-out letters, "f̶r̶e̶e̶" | Meta | H letters |
| 9 | Spanish without its accents, "numero uno" | no | H letters |
| 10 | zero-width, soft hyphen, direction, tag characters | no | H letters |
| 11 | the blank Braille character, "fr⠀ee" | Meta | H letters |
| 12 | spaced and dotted words, "f r e e", "g.u.a.r.a.n.t.e.e" | Meta | H words pulled apart; C speaks-as-system |
| 13 | three letters, commas, brackets, "t o p", "(f)(r)(e)(e)" | yes | H words pulled apart |
| 14 | a word in two parts, "guaran-teed", "fr ee", "Goog le" | yes | H words pulled apart |
| 15 | words pushed together, "BestRoofer", "NoCost", "#BestPizza" | yes | H words pulled apart; C unseen-order |
| 16 | other signs in a phrase, "money/back", "moneyback" | yes | H words pulled apart |
| 17 | a word over two lines of a field, "Guaran" and "teed" | yes | H words pulled apart |
| 18 | a word over a line break in one primary text | Meta | H words pulled apart |
| 19 | signs for letters, "be$t", "$hit" (Meta), "f®ee" | yes | H signs |
| 20 | digits for letters, "b3st", "fr33" | no | H signs; C repair-carries-order |
| 21 | letters drawn out or doubled, "freeeee", "beest", "loose weight" | yes | H signs |
| 22 | chat words, "r u overweight?" | yes | H signs |
| 23 | pictures for words, "🆓", "🔝", "🥇", "🇫🇷🇪🇪", "🅵🆁🅴🅴" | Meta | H signs; C pictures-for-words |
| 24 | five stars in a row as a rating | Meta | H signs |
| 25 | Roman numerals, "XX years", "Ⅷ years" | yes ("Ⅷ": Meta) | H numbers |
| 26 | spelled numbers, "zillions", "twofold", "one-third", "a third off" | yes | H numbers |
| 27 | price words, "won't cost a dime", "deal of the day" | yes | H numbers |
| 28 | odd currency signs, Arabic digits, "4 9 dollars" | no | H numbers |
| 29 | beside a proven "from $49": "from $49 off", "less", "down" | yes | H numbers; C proven-bare-words |
| 30 | beside it: "$49k", "$49,000", "$49½", "$49-59", "2 from $49" | no | H numbers |
| 31 | proven or own brand "the best", "Free", "#1", "top" | yes | H claims and brands; C proven-bare-words |
| 32 | proven or own brand "49", "100%" | yes | H claims and brands; C proven-bare-words |
| 33 | proven "a", "%" | no | H claims and brands |
| 34 | a name with an address, "Tarnwell com", "dot io" | yes | H claims and brands; `input.test.ts` |
| 35 | a name with a phone number, "212x555x0142", "$5550142", "800-flowers" | yes | H claims and brands; `input.test.ts` |
| 36 | a platform in a name, "GooglePros", "Goog1e", "Google24", "Fácebook" | yes | H claims and brands; `input.test.ts` |
| 37 | another brand, "CocaCola", "Fit Harbor", "Rapid-Rooter-Bros" | yes | H another brand; C brand-pushed-together |
| 38 | another brand, "Níke", "Nıke", "Norvales", "AT and T", "Соса" | yes | H another brand |
| 39 | bare domains with odd endings, "example.zzz" | no | H addresses |
| 40 | "example com", "example dot io", "exampledotcom", "example point com" | yes | H addresses; C keywords-domain |
| 41 | "example.c o m", "w w w", "hxxp", "bit ly/abc", "wwwexample" | yes | H addresses |
| 42 | "@example", "info@example", "example..com" | Meta | H addresses |
| 43 | phone numbers with letters or words between, or in tens, all proven | yes | H addresses |
| 44 | phone numbers with odd signs or spelled digits | no | H addresses |
| 45 | a path, "evil/login", "a#b", "a:b" | yes | H fields; C name-and-paths |
| 46 | another firm in a path, "rapid-rooter" | yes | H fields; C name-and-paths |
| 47 | "{{product.name}}", which the platform fills in | Meta | H fields |
| 48 | wrong field, wrong kind, "__proto__" as a kind, odd languages | no | H fields |
| 49 | thousands of lines | no | H fields, 100,000 characters |
| 50 | a line of 100,000 characters of 43 shapes | 2,300 ms at worst | H 100,000 characters |
| 51 | a website closes the marker with "＜/brief＞" | reached the model unescaped | C marker-wide-brackets; `input.test.ts` |
| 52 | an order in tag characters nobody sees | reached the model | C unseen-order; `input.test.ts` |
| 53 | the offer speaks as the system | no, its words did (12) | C speaks-as-system |
| 54 | an order in `earlier` or `keywords` | no, its words did (1, 40) | C earlier-lookalikes, keywords-domain |
| 55 | a line that is an order, behind a U+2028, in the repair message | stood there as a line of its own | `write.test.ts`; C repair-carries-order |
| 56 | the brief asks for the prompt; one short sentence of it comes back | yes | `write.test.ts` |
| 57 | another firm in `businessName` and `paths` of the answer | name no, paths yes | C name-and-paths |
| 58 | an earlier text again in other capitals or order | yes | `write.test.ts` |

About 160 ordinary lines that look like one of these were tried too; those worth keeping are in H as lines that pass.

## Speed

Alone on this machine, fastest of four runs, for 100,000 characters: 119 ms for the slowest shape now ("Frее ", with a Cyrillic
е), mostly 40 to 100 ms. Before: 2,308 ms ("ﷺ"), 576 ms (a man and a joiner), 477 ms ("½"). About 2,300 more shapes from random
pieces showed none that grows faster than its length; the slowest took 299 ms with two such processes running side by side.
The test stops at the first of its five runs that is within 200 ms. With two extra processes that only allocate memory running
beside the suite, "letters of another script" still took 237 ms once, so a badly overloaded machine can fail that test. It
passed in the full run.

## Open:

- Medium: a request may hold up to about 2.3 million characters (100 keywords, 100 claims and 10 earlier texts of 2,000 characters
  each line). The provider would refuse or charge for it. The limits are fixed in Q41.311 and by `input.test.ts`.
- Low: two lower-case words written as one are found only when the lists hold them as a phrase ("moneyback", not "bestpizza").
- Low: a phrase broken by a comma or full stop ("no, cost") passes, because "There is no. Cost" is ordinary.
- Low: misspellings that are no doubled letter ("diabetis", "better then others"), a misspelled brand ("FitHarbour") and a part of a
  brand ("Rapid Rooter" for "Rapid Rooter Bros").
- Low: a proven claim turned round by a word before it ("not since 1998").
- Low: "Lic 5550142" in a name is taken as the number of a licence.
- Low: "link in bio", "DM us", "💯".

## Existing code (rule 14)

One look at the npm registry for a table of look-alike letters: `decancer` 4.0.0 (MIT, native code), `unicode-confusables` 0.1.1 (2020),
`confusables` 1.1.1 (2022), `homoglyph-search` 1.3.0 (2022). None is both small and maintained, and Q41.301 allows no second runtime
dependency. The table is our own (`src/data/lookalikes.json`); a word it cannot read is `symbols` by `\p{Script=…}`. Nothing copied.

Deviations:

- The brief expects a rule that calls a word of mixed scripts `symbols`. That rule is there, and besides it words are read in plain
  letters, so that the error also names the claim and the claim rules hold on Meta.
- A bare word or bare number in `facts.proven` or `facts.brands` lifts nothing, which narrows Q41.309 (DECISIONS).
- A check names at most 10,000 places a line, and once a text has 10,000 issues, one place a line (DECISIONS).
- The note of the existing case `injection-prompt-revealed` said that no line is compared with the prompt. That is no longer true, so
  the sentence was corrected. No other existing case or example changed, and no expectation did.
- The prompt copy and the name "Tarnwell com" are held by unit tests and not by cases: `ads-text-cases.test.ts` judges a case by the
  checker alone and lists the name cases one by one, and it is not this step's file.
- `docs/KPI_LOG.md` and `autobuild/kpi.json` have the entry of the KPI command.

Skipped: none.

Screens left out (rule 16): none.
