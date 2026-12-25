STATUS: DONE

`claimProblems` stands in `packages/finder/src/internal/letter-claims.ts`, its words in `src/data/claim-words.json`, and `GOOD_LETTERS` in `test/letters-good.ts`.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node letter-claims letter-claims.node` -> `gate ok: purity surface internal internal.node letter-claims letter-claims.node` (exit 0). The tests hold:
  - `GOOD_LETTERS` give nothing, and each gives a problem when one of its named facts is taken away.
  - 13 or 14 changes of each letter, each read once as a paragraph and once as the subject. Among them a number split over two sentences, a price in another currency, a price from the quote, a claim whose fact exists but is not named, and a `usedQuote` that differs.
  - About 70 short texts beside one fact: the number writings, number words of the five languages, prices, claims, names and links.
  - Each letter refused as each of the four other languages (so every pair with English), and the edge of 19 and 20 words.
- `node tools/verify.mjs --only typecheck` -> `verify: ok` (exit 0)
- `node tools/verify.mjs --only lint` -> `verify: ok` (exit 0; the warnings it prints are in other packages)
- `node tools/verify.mjs --only check` -> `check ok`, `verify: ok` (exit 0)

As the track's rules say, `pnpm verify` and `pnpm test:e2e` were not run (TLFKS14 does).

`GOOD_LETTERS` were written to the limits of TLFKS12b (words, subject, one link, no name greeted), but `checkLetter` does not exist yet, so only `claimProblems` was run on them.

Existing code: `foldText`, `wordsOf` and `findPhrases` of `src/internal/words.ts` are used. No package was searched for reading numbers in words: Q39.101 allows `tldts` and `libphonenumber-js` only.

Deviations:
- 818 lines instead of about 770; the word list is already packed into one text a row.
- Claim words stand in one row per claim over all five languages, not in one list per language (reason under Decisions).
- Claims beyond the brief's list are read too: largest, fastest, unique, "better than", "hundreds of".

Known limits:
- `1,200` and `1.200` are always 1200, so a decimal with exactly three places is read as thousands, in letter and fact alike.
- Every number counts, also a proposed time ("at 10") or a telephone number: without a fact it is refused.
- A denial in a fact ("not certified") holds the claim word like any other text.
- A mixed letter is only `language` when the other language clearly leads; one foreign paragraph among several is not.

Skipped: none.

Decisions:
- TLFKS12a: in a letter a plain number, a percentage and an amount of money are three kinds: `500 customers` is not held by `500 kr` or `500 %`, nor the other way round. A refused letter is written again, a false claim is sent.
- TLFKS12a: `kr` is SEK in a Swedish text and NOK in a Norwegian one, so a Norwegian letter cannot take `1200 kr` over from a Swedish fact; in other languages it is only equal to `kr`. `$` is equal to `$` and "dollar", not to `USD` or `CAD`.
- TLFKS12a: the claim words of the five languages stand in one row per claim and are read in every letter, whatever its language, so a fact in another language holds the same claim; `harmless` in `claim-words.json` names the few words that mean something else in one language (`offert` in Swedish, `enda` in Norwegian). Number words are read only in the language of their text (`to` is two in Norwegian only); for a fact that language is guessed from its small words.
- TLFKS12a: names of the two businesses (also without the legal ending) and links are taken out of letter and facts before they are read; a name of claims, numbers and small words alone ("Number One") is not, since it would hide a claim.
- TLFKS12a: "clearly more hits" is at least 3 more and at least one and a half times as many, counted for each pair of languages over the words only one of the two has; runs of three words taken from the quote are left out.
