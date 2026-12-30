STATUS: DONE

Verify: exit 0 (the step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another; no whole `pnpm verify`, as the brief says).

## What was built

`packages/market` (`@erp/market`): `src/form.ts`, `src/docs.ts`, `src/parse.ts`, `src/bytes.ts`, `src/index.ts`; `test/documents.ts` (`listingDoc`, `wantedDoc`, `marketProfile`, `dealTerms`, each from a seed) and six test files. Wiring: `'market'` in `tools/checks/layout.mjs`; in `.dependency-cruiser.cjs` the folder, the allowed list, the `continue` and the rule `market-core`; `pnpm-lock.yaml` by `pnpm install`.

## Done when

`pnpm test packages/market/test/` -> `Test Files 6 passed (6)`, `Tests 243 passed (243)`.

- `docs.test.ts`: limits at, under and over each edge; refusals with path and code; round trip of bytes over 1,000 documents of each kind (10 blocks of 100); `cleanText` twice is once; `shownProfile` has three members. Passes.
- `members.test.ts`: member names of the four documents, read from the schemas at every depth (each object checked strict), equal a hand list; its comment says a new name needs an independently reviewed change. Passes.
- `imports.test.ts`: reads every import and refused name of `src`, with a planted case per refusal. Passes.
- `surface.test.ts`: exactly the exported values and types. Passes.
- `size.test.ts`: `@erp/market bundled: 8727 bytes of 40000`. Passes.
- `words.test.ts`: no word of one industry in `src`, comments included. Passes.
- `pnpm install --frozen-lockfile` -> `Done`, exit 0.
- `--only typecheck` -> exit 0; `--only lint` -> exit 0; `--only check` -> `check ok: ... selftest`, exit 0.

## Telephone numbers

npm has `libphonenumber-js` 1.13.17 (MIT, in the catalog). It finds numbers in text, but bundled with its smallest data takes 144,557 bytes (measured by the planner), over three times this package's limit of 40,000, so S02 writes its own.

## Existing code

No registry search: the step is this product's own documents. Used `zod` and `isCurrency` of `@erp/money`; `bytesOf` is its own few lines, because the package may import nothing else of the workspace (`canonicalJson` of `@erp/workflow` is out of reach). No file copied; `THIRD_PARTY.md` untouched.

## For later tracks

- A listing's price, and so its tax word, may be null, while `DealTerms.tax` is never null: the server has to ask for the tax word before an agreement.
- `bytesOf` writes any object; hash only what a parser gave back.

## Choices

- Decided: the input is copied once into plain data under the running total (member names count toward the 131,072 units); the schemas read only the copy, so a getter is read once.
- Decided: `too_large` and `not_readable` are the only issue of their answer.
- Decided: `cleanText` also takes out half a surrogate pair, so that twice is once; the parsers refuse it first (`not_text`).
- Decided: `classKeys` and `email` are exact strings (`bad_form` if cleaning would change them); registration number, tax number, postal code and phone are cleaned free text.
- Decided: a wrong word for `how`, `tax` or `measure`, and a code of the wrong length with a fixed pattern (country, hash, decimal), is `bad_form`.
- Decided: a maker or model with an empty `normName` in a wanted list is `empty`.
- Decided: `agreedAt` is 0 to 8,640,000,000,000,000 and `termsVersion` 1 to the largest safe integer, else `out_of_range`.
- Decided: an own member of a list besides its entries, and a member named by a symbol, are `unknown_member`.
- Decided: `names_nothing` and `years_reversed` are reported once the members themselves hold.
- Decided: the package's `typecheck` script also checks `tsconfig.test.json`, as `packages/posts` does.

Deviations: none.

Skipped: none.
