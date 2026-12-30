# TSHO18S01 · The package `@erp/market` and its documents

## Outcome

`packages/market` exists, passes every check a new package meets, and says strictly what a listing, a wanted list, a
business's profile and the terms of a sale may hold. Every document has one form of bytes, because a server will hash it
and two sides must get the same hash. An unknown member is refused and never dropped: that is how a secret stays inside.

## How this step is checked

- `pg_ctlcluster 16 main start` once, then the test files under "Done when" by path (`pnpm test <file>`, no vitest project
  named), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another.
- **Nobody runs a whole `pnpm verify` here, neither builder nor reviewer.** These commands replace every line of the rules or the prompt that asks for it; the track session runs it
  once, at closing. The report has a line that begins `Verify: exit 0`, which means the step's own tests and the three `--only` runs.
- Neutral words everywhere (unit, seller, buyer, maker, model, listing). No account name, key, private detail or name of an AI model
  in code, tests or report. A choice this brief leaves to you goes into the report as a line `Decided: …`, not into
  `docs/DECISIONS.md` (the acceptance step writes there).

## Read

- `packages/experiment-rules/package.json`, `packages/posts/package.json`, `packages/posts/tsconfig.json`,
  `packages/posts/tsconfig.test.json` (the form of a pure package whose tests are type-checked)
- `packages/posts/test/pure.test.ts` and `packages/posts/test/surface.test.ts` (patterns of two tests)
- `packages/money/src/index.ts`; `.dependency-cruiser.cjs` lines 1 to 140, 300 to 345 and the rule `posts-core`; `tools/checks/layout.mjs`

## Owns

`packages/market/**`; `tools/checks/layout.mjs` (one name); `.dependency-cruiser.cjs` (four places below); `pnpm-lock.yaml` (by `pnpm install`).

## The package and the checks it meets

- `package.json`: `@erp/market`, `0.0.0`, `private`, `type: module`, `sideEffects: false`, one export `"." : "./src/index.ts"`, script
  `typecheck` as in `packages/posts`; `dependencies`: `"@erp/money": "workspace:*"`, `"zod": "catalog:"`; `devDependencies`: `@types/node`,
  `fast-check`, `typescript`, `vitest`, all `"catalog:"`. Everything is in the catalog and in the list of `pins.mjs`: change neither.
  `tsconfig.json` and `tsconfig.test.json` as `packages/posts`. Then `pnpm install`. There are no tsconfig references and no
  check of dead code in this repository.
- Check `layout`: add `'market'` to `packages` in `tools/checks/layout.mjs`.
- Check `imports`, in `.dependency-cruiser.cjs`: `'packages/market'` in `folders`; `'packages/market': [T('money')]` in `allowed`, with a comment;
  a `continue` for it in the loop that adds `script-sdk` (it imports `@erp/money` and nothing else of the workspace); a rule
  `market-core` like `posts-core` (no Node built-in in `packages/market/src/`).
- Check `no-crm-code`: in `src` the words `deal`, `contact`, `company`, `companies` may stand neither as an identifier nor as a whole word in
  a string (comments may; `DealTerms` and `deal_agreed` are fine). Do not touch the check. Its reader takes a quote inside a regular expression for
  the start of a string: write `\u0027` there.
- `licences`: nothing new is installed. `THIRD_PARTY.md` is untouched, because nothing is copied.
- Tests begin with `// @vitest-environment node`. No timeout, skip or retry; a test case stays well under 5 s, so big counts are cut into blocks.

## Q56.1801, Q56.1802: pure, and the form of text

- `src` imports only `zod`, `@erp/money` and its own files; no clock, no chance, no `Intl`, no `toLocale…`, no `Date` at all (a day is checked by
  arithmetic). A time is whole milliseconds since 1970; an amount a whole number of minor units from 1 to 1,000,000,000,000.
- What takes `unknown` answers `{ ok: true, value }` or `{ ok: false, issues }` and never throws, not even for a getter or proxy that throws.
- `Text = Readonly<Record<string, string>>`: 1 to 10 languages, key `^[a-z]{2,3}(-[A-Z]{2})?$` (`en`, `ar`, `ar-XB`).
- `cleanText(s, lines)`: takes out `\p{Default_Ignorable_Code_Point}` (it holds the marks of direction U+202A to U+202E, U+2066 to U+2069 and all without
  width); a tab, and a line feed where `lines` is false, become one space; every other control character and U+2028, U+2029 goes; then NFC, then trimmed.
  Applying it twice changes nothing. A lone surrogate is refused (`not_text`).
- `normName(s)`: NFKD, marks (`\p{M}`) removed, lower case, only `\p{L}` and `\p{N}` left, `ς` as `σ`. The one place that makes `maker_norm`, `model_norm`.
- Characters are counted as code points after `cleanText`. A raw string longer than 10 times its limit is `too_long` unread. An empty string is
  refused (`empty`): `null` is how a document says nothing. Only free text is cleaned; codes, days and decimals must be exact (`' SE'` is refused).

## Q56.1803 to Q56.1805, Q56.1815: the documents (`format: 1`)

Wherever a member of this name or type comes again, its limits are the same. `Usage` = `{ amount; measure; unit }`, `PriceTax` = `'without' | 'with' | 'on_margin'`.

- `ListingDoc`: `{ format; words: Text; classWord: Text; maker, model, variant: string | null; year: number | null; usage: { amount: string; measure: 'distance' | 'hours' | 'count';
  unit: string } | null; colour: string | null; facts: { label: Text; value: Text }[]; equipment: string[]; condition: string | null;
  price: { amount: number; currency: string; tax: 'without' | 'with' | 'on_margin' } | null; place: { country; region }; availableFrom: string | null; pictures: number }`.
  Limits: `words` 3 to 120 per language, `classWord` 1 to 60; maker, model, variant, colour 80; `year` 1850 to 2100; `usage.amount`
  `^(0|[1-9]\d{0,8})(\.\d{1,2})?$`, `usage.unit` 10; 40 facts, label 60, value 200 per language; 200 equipment of 120; `condition` 4,000,
  lines; currency by `isCurrency`; country `^[A-Z]{2}$`, region 80; `availableFrom` a real day `YYYY-MM-DD`; `pictures` 0 to 20.
- `WantedDoc`: `{ format; words: Text /* 3 to 120 */; text: string | null /* 1,000, lines */; classKeys: string[] /* <= 10, each 1 to 60 */; maker: string | null /* 80 */; models: string[] /* <= 10, each 80 */;
  yearFrom, yearTo: number | null /* 1850 to 2100 */; usageMax: Usage | null; priceMax: { amount /* 1 to 1,000,000,000,000 */; currency /* isCurrency */ } | null; countries: string[] /* <= 30, each `^[A-Z]{2}$`, empty = every */ }`.
  At least one of class, maker or model is named (`names_nothing`); `yearFrom` not above `yearTo`; a maker or model whose `normName` is empty is refused.
- `MarketProfile`: `{ format; name; legalName; registrationNumber; taxNumber: string | null; address: { lines: string[] /* 1 to 3 */; postalCode; city; country }; region; email; phone: string | null }`,
  each string 1 to 120, `country` `^[A-Z]{2}$`, `email` `^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$`. All but `taxNumber` and `phone` are needed. `shownProfile(p)` gives `{ name, country, region }` and no other member.
- `DealTerms`: `{ format; how: 'offer' | 'auction'; listingSha256 /* 64 of 0-9a-f */; words: Text; amount; currency; tax /* as price.tax, never null */; seller, buyer: MarketProfile;
  termsVersion /* >= 1 */; agreedAt; fee: { amount /* 0 allowed here */; currency } }`. A listing's price, and so its tax word, may be null: write under `For later tracks` in the report
  that the server has to ask for the tax word before an agreement.

## Q56.1806, Q56.1807: strict, one form of bytes, no member for a secret

- `parseListing`, `parseWanted`, `parseProfile`, `parseDealTerms` take `unknown`. "An unknown member anywhere, at any depth, is an issue `unknown_member` with its path; so are
  `__proto__` and a number where a string belongs. Nothing is dropped silently and nothing is corrected but the text form." Trap, measured: `z.record` of
  the installed zod **drops** an own member `__proto__` without a word, so check the members of a `Text` yourself. An object that is no plain object is `wrong_type`.
- An issue is `{ path: readonly (string | number)[]; code }`; "a path and a code, never the value". A name that came from outside is cut to 40 characters; at most
  100 issues. The number of entries of a list is checked before its entries.
- No input is slow: before anything is cleaned, a running total over the input stops at 131,072 UTF-16 units of raw strings or 5,000 members and entries, and answers `too_large` (a cycle ends there too). It adds
  `length`, never reads a string or a list to the end.
- `IssueCode`: `unknown_member`, `missing`, `wrong_type`, `bad_format` (`format` is not 1), `empty`, `too_short`, `too_long`, `too_few`, `too_many`, `out_of_range`, `not_whole`, `bad_form` (a pattern), `bad_day`, `bad_language`, `unknown_currency`, `not_text`,
  `names_nothing`, `years_reversed`, `not_rising` (S04), `too_large`, `not_readable` (a getter or proxy threw).
- `bytesOf(doc): string`: members sorted by code unit, no space, no `undefined`. Each document at most 65,536 bytes of UTF-8 in this form (`too_large`).
  `parse(JSON.parse(bytesOf(d)))` gives `d` again (−0 is read as 0).
- The types have no member for an identifier, a cost, a margin, a purchase, a customer, a record id, a file id or a note.

## Interfaces

`src/form.ts` (`Text`, `cleanText`, `normName`), `src/docs.ts` (types, schemas; schemas are not exported from the index), `src/parse.ts`, `src/bytes.ts`, `src/index.ts` (named
export clauses only). Exported types: `Text`, `ListingDoc`, `WantedDoc`, `MarketProfile`, `ShownProfile`, `DealTerms`, `Usage`, `PriceTax`, `Issue`, `IssueCode`, `Parsed<T>`; values: `cleanText`, `normName`,
the four parsers, `bytesOf`, `shownProfile`. `test/documents.ts` (no test in it) generates whole documents of each kind from a seed; later steps use it. S02 to S04 add `text.ts`, `find.ts`, `match.ts`, `match-cases.ts`, `fee.ts`, `terms.ts`, `lists.ts`, `auction.ts`, `states.ts`.

## Done when

- `docs.test.ts`: every limit at, under and over its edge; every refusal above with path and code; the round trip of bytes over 1,000 generated documents of each
  kind; `cleanText` twice is once; `shownProfile` has three members.
- `members.test.ts`: the member names of the four documents, read from the schemas at every depth, equal a list written by hand; its comment says that a
  new name needs an independently reviewed change.
- `imports.test.ts` (pattern `packages/posts/test/pure.test.ts`): reads every import and refused name of `src` (the two packages are allowed to every file), with a planted case per refusal.
- `surface.test.ts`: exactly the exported values and types. `size.test.ts`: the index bundled and minified by `esbuild`, `zod` external, is at most 40,000 bytes, printed.
- `words.test.ts`: no word of one industry in `src` (boat, yacht, ship, vessel, car, vehicle, truck, trailer, caravan, tractor, engine, hull, vin, hin, mileage …) as a whole word,
  comments too. (The planned check `neutral-words` does not exist yet.)
- The report says what npm has for finding telephone numbers: `libphonenumber-js` 1.13.17 (MIT, in the catalog) finds them in text, but bundled with its smallest data takes
  144,557 bytes (measured by the planner), over three times the whole package's limit, so S02 writes its own.
- `pnpm install --frozen-lockfile` and the three `--only` runs exit 0; the report has `Verify: exit 0`.

## Out of scope

Hashing; texts for issue codes (a catalog's); everything of S02 to S04; `docs/ARCHITECTURE.md` (acceptance step).
