# TSHO18S02 · What free text may not hold

## Outcome

`textIssues` finds an identifier, a telephone number, an e-mail address, a web address or the seller's name in free text, however it is spelled, and says where, so that a screen can
mark the place before anything leaves the business. An honest description is left alone.

## How this step is checked

- `pg_ctlcluster 16 main start` once, then the test files under "Done when" by path (`pnpm test <file>`, no vitest project
  named), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another.
- **Nobody runs a whole `pnpm verify` here, neither builder nor reviewer.** These commands replace every line of the rules or the prompt that asks for it; the track session runs it
  once, at closing. The report has a line that begins `Verify: exit 0`, which means the step's own tests and the three `--only` runs.
- Neutral words in `src` (unit, seller, buyer, maker, model, listing); the invented descriptions of the test may name kinds of units. Invented names, `example` addresses and
  invented numbers only. No account name, key, private detail or name of an AI model anywhere. Choices left to you: a line `Decided: …` in the report.

## Read

- `packages/market/src/form.ts`, `src/docs.ts`, `src/index.ts`; `packages/market/test/surface.test.ts`, `test/documents.ts`
- Nothing else. `libphonenumber-js` is not used (144,557 bytes; the whole package may have 40,000).

## Owns

`packages/market/src/text.ts` (and `src/text-*.ts` if you split it), `src/index.ts`; `packages/market/test/text.test.ts`, `test/honest-texts.ts`, `test/surface.test.ts`.

## Do not change

Any other file of `packages/market` (S01's documents and tests are fixed), other packages, `tools/`, `.dependency-cruiser.cjs`.

## Interfaces

```ts
type TextIssueKind = 'identifier' | 'phone' | 'email' | 'web' | 'name';
interface TextIssue { kind: TextIssueKind; at: number; length: number }          // UTF-16 positions in the text as given
textIssues(text: string, look: { identifiers: readonly string[]; names?: readonly string[] }): TextIssue[]        // by `at`, then kind
listingTextIssues(doc: ListingDoc, look): (TextIssue & { path: readonly (string | number)[] })[]
hiddenNames(p: MarketProfile): string[]   // name, legalName, the domain of the e-mail address: what a caller passes as `names`
```

## The rules (Q56.1808; the settled points are marked →)

"Before looking, the text is brought to NFKC, digits of other scripts to 0 to 9, characters without width removed."
→ Work code point by code point with a map back to the place in the given text: drop `\p{Default_Ignorable_Code_Point}`, NFKD (it holds all that NFKC folds), drop marks (`\p{M}`), any `\p{Nd}` to its digit,
lower case. Text, identifiers and names go through the same function, so composed and decomposed letters are equal. `at` and `length` cover the first to the last given character of the hit, also when a character became several.

- *identifier*: "each given identifier of 5 characters or more, compared without spaces, dashes, dots and slashes and without case, also when it runs over two words. One of fewer than 5
  characters is looked for as a whole word." → Compared by letters and digits alone, so any other sign between them hides nothing; the 5 are counted so too; an identifier with none is skipped. A shorter one is compared the same way, with no letter or digit directly before or after: `AB12` is found
  in `AB 12`, `AB12` and `AB-12`, not in `CAB12` or `AB123`.
- *phone*: "7 to 15 digits with spaces, dots, dashes, slashes or brackets between them that begin with `+`, `00` or `0`; or 9 to 15 such digits in a row without a letter. A price such as
  `1 250 000`, a year span and a measure such as `120/80 16` are no hit."
  → Dash means any `\p{Pd}` and U+2212; space any `\s`. In the first form up to 3 such signs may stand between two digits, in the second up to 2 (so `1 250 000 - 1 400 000` is two numbers). 
  → A joined run of more than 15 digits is searched on: a part that starts at a digit group beginning with `+`, `00` or `0` and takes the following whole groups as far as 15 digits, 7 at least, is a hit; then on after it. So
  `0701234567 0737654321` is two hits, and `1 250 000 0701234567` and `01/02/2023 0701234567` have one, the number. Only one unbroken string of more than 15 digits is no hit.
  → No hit: a run that is exactly one valid date (`01/02/2023`, `2023-01-02`; year 1850 to 2100), or only years (`2015 2017 2019`); the same for such a part.
  → A letter directly before a digit excuses the unbroken digit group it touches and no more (`A123456789`), because the screen tells people to "write a letter in front" of a long part number; the search goes on after that
  group, so `X5 0701234567` is a hit. Not excused: a `+`, and letters that end in a word for calling: tel, telefon, telefonnummer, tlf, tfn, ph, phone, fon, mob, mobil, mobile, call, ring, nr, whatsapp (`telefon0701234567` is a hit).
  → A price of nine digits (`125 000 000`) is a hit, by the letter of the rule.
- *email*: "the usual form, and with `(at)`, `[at]`, `(dot)`, `[dot]`" → with or without spaces around those, letters of every script. Start at the sign and read outward at most 64 characters, so that the time stays linear.
- *web*: "`http`, `www.`, or a name ending in one of a short list of endings kept in the package, followed by a space, a slash or the end."
  → Also followed by `. , ; : ! ? ) ] " '` or a line feed, as at the end of a sentence; `(dot)` and `[dot]` count as a dot. Endings: com, net, org, info, biz, eu, shop, store, online, site, app, io, se, no, dk, fi, de, nl, be, fr, es,
  it, pt, at, ch, pl, uk, ie. A web hit inside an e-mail hit is left out; other kinds may overlap and are all given.
- *name*: compared as an identifier.
- "`listingTextIssues` runs it over **every** string of a document, labels and equipment too, and adds the path." → Every string value, `usage.amount` too, found by walking the
  document and never by a list of members, so that a later member cannot be forgotten.
- "Not promised, and said on the screen: a number in words, a postal address, any other name." Lookalike letters of another script and an identifier spread over two members are not promised either: say so in the comment of the function, and
under `For later tracks` in the report, for the text of the screen.

No regular expression may take more than linear time: no nested or neighbouring open repetition over the same characters.

## Done when

- `text.test.ts` holds a table with at least 12 cases a kind, hits and near misses, each asserting kind, `at` and `length` against the text as given; every example above is one of them, `é` both composed and decomposed in text, identifier and name, also after characters
  outside the basic plane, and with full-width, Arabic-Indic and Devanagari digits.
- **KPI, honest texts:** `test/honest-texts.ts` has 300 different descriptions of boats, machines, pumps and trailers, written out (no template filled 300 times), 15 to 60 words, at least 40 each in
  English, Swedish and German, with prices, sizes, years, dates and part numbers. **Write them before the finder and never change one because it hits.** At most 6 (2 %) have a hit; the test prints which.
  A hit that the rules above ask for counts all the same.
- Linear work: for `'0 '`, `'+1-'`, `'a@'`, `'a.'`, `'(at)'`, `'www.'` and `'1/'` repeated, the best CPU time (`process.cpuUsage()`) of 5 runs at 32,000 characters is at most 20 times that at 4,000
  (8 times is linear, 64 is quadratic); a reading below 0.2 ms counts as 0.2 ms. Repeat the measured call enough times that a reading is over 1 ms.
- `surface.test.ts` names the new exports; `imports.test.ts` and `size.test.ts` still pass.
- The three `--only` runs exit 0; the report has `Verify: exit 0` and the number of honest texts with a hit.

## Out of scope

The words a screen shows for a kind; the patterns staff look for (another track); the speed KPI of 5 ms (S05 measures it, but do not make it hard to reach).
