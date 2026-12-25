STATUS: DONE

`checkLetter` stands in `packages/finder/src/letter.ts`, its words in `src/data/letter-words.json`, its tests in `test/letter-run.ts` with the two callers.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node letter letter.node letter-claims letter-claims.node` -> `gate ok: purity surface internal internal.node letter letter.node letter-claims letter-claims.node` (exit 0; 226 tests in each of `letter` and `letter.node`). The tests hold:
  - 196 changed letters as short tuples with their exact list (32 each in sv, fi, nb, fr; 68 in en), beside the 5 `GOOD_LETTERS` and 5 good follow-up letters (long texts as named constants). More than 8 are good.
  - Every problem in every language: a test counts them; `language` is tested by asking for each other language.
  - Both edges of 120 and 60 words in every language, of 3 and 60 characters; the tenant's own subdomain allowed; two shops on one host refused; two problems at once in every language; the order of the type for every letter.
  - Drafts of the wrong shape give `length`; seven kinds of invisible characters are refused and the text is read without them.
- `node tools/verify.mjs --only typecheck` -> `verify: ok` (exit 0)
- `node tools/verify.mjs --only lint` -> `verify: ok` (exit 0)
- `node tools/verify.mjs --only check` -> `check ok`, `verify: ok` (exit 0)

As the track's rules say, `pnpm verify` and `pnpm test:e2e` were not run (TLFKS14 does).

Existing code: `foldText`, `wordsOf`, `phraseList`, `findPhrases`, `sameOwnDomain`, `registeredDomainOf` and `claimProblems` are used. No package was searched: the track allows `tldts` and `libphonenumber-js` only.

Deviations:
- `packages/finder/test/letters-good.ts` (TLFKS12a, not under "Owns") was changed and must be taken over with this step: ten host names went from `klarputs.example` to `klarputs.example.com` and so on. `sameOwnDomain` is false for every host under `.example`, which is on no list of real endings, so the good letters could never pass `link`. `letter-claims.ts` was not changed.
- Greeting words, titles and names are searched with signs and capitals kept, so they do not go through `wordsOf`; the search itself is still `findPhrases`.

Known limits:
- A Swedish greeting with "Bästa" and a Norwegian one with "Beste" is also `claim_without_fact`, since `claimProblems` reads the word as "best". `Hej` and `Kära` pass.
- An inflected business name in a greeting ("Hei Kahvila Lehmuksen väki") is refused as a person.
- A person who is only mentioned without a title ("We spoke to Anna Smith", "Till Anna Svensson") is not found; a greeting, an address and a title are.
- Two sentences with an exclamation mark, a greeting included ("Hej Kafé Linden!" and "Ha en fin dag!"), are `pressure`, as the brief says.
- A draft of 30,000 repeated short pieces takes one to two seconds on this busy machine; no limit on its size is set here.

Skipped: none.

Decisions (already at the end of docs/DECISIONS.md):
- TLFKS12b: words are counted in the paragraphs only, between spaces and dashes, and a link is one word; the subject has its own limit. A paragraph without a letter or digit counts as empty.
- TLFKS12b: after a greeting word a capital word that is on no general list is a person, also when it is a place or half of the business's name ("Hej Linden"); behind a comma only when it stands alone (`Hej, Anna!`, not `Hej, Vi såg …`). Later in the letter a name is found by about 200 common first names standing alone between signs, by a title before it, or as an unknown capital word behind a comma in a sentence that speaks to the recipient. A refused letter is written again.
- TLFKS12b: `sensitive` needs words for the recipient beside the term (`your illness`, `ni är skuldsatta`, at most one word between), so a letter to a clinic may say what the clinic does.
- TLFKS12b: names of the two businesses, exactly as written (also without the legal ending or the article), are taken out before greeting, pressure, placeholder and sensitive words are read; the words for a model are read with the names in.
- TLFKS12b: every character that Unicode calls ignorable is `instruction`, so also the variation sign in some emoji: hidden text can be carried in them.
- TLFKS12b: a bare host name counts as a link when its ending is a real one, as mail programs do, so a business called `Name.se` cannot be named that way in a letter.
