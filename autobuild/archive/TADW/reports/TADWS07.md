STATUS: DONE

# TADWS07 · Facts and brands; the checker complete

## Done when

1. **`pnpm test packages/ads-text` passes with `OPEN_CODES` empty; the figures are at their targets.**
   `Test Files 12 passed (12)`, `Tests 896 passed (896)`. `.tmp/ads-text-examples.json`: `badPassed` 0 of 499, `openCodes` `[]`,
   `goodRefused` 14 of 417 (3.4 %, limit 5 %). The 14 ids are in its `misses`; ten are "gluten-free", "feel free", "top floor" and
   the like, which stay refused unless proven.
2. **`test/facts.test.ts` covers each sentence of Q41.309 with a case that passes and one that does not.** 142 tests: figures,
   proven claims, own brands, other brands, `businessName`, ignored entries, credit, phone numbers, web addresses.
   `test/generated.test.ts`: 5,000 texts, seed 20261222 (printed), in ten batches; the batches together took 2.2 to 2.5 s in the
   last two runs of that file alone, with no raised timeout.
3. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each (32.7 s, 4.8 s, 91.9 s).
4. **The full `pnpm verify`**, with the script of the gate note, once, on the final files:

Verify: exit 0 in 1751 s

`Test Files 1414 passed | 26 skipped (1440)`, `Tests 51637 passed | 46 skipped (51683)`, no failed test;
`proof 311758b7f00d27316a1b7dd95698d312f72a3f1d`, with `facts.test.ts` passed in it.

Corrected expectations: none.

## What was built

- `src/facts.ts`: which places a proven claim or an own brand allows, where another brand stands, and every figure with its sign,
  currency and unit. `src/contacts.ts`: phone numbers and web or email addresses.
- `src/check.ts`: words with `unlessProven` and figures go through the lifting; `other_brand` for every field and the name.
- `src/rules/style.json`: six rules for phone numbers and addresses, with their pages. Google's and Microsoft's pages on phone
  numbers were opened again and confirm the rule. No page forbids an address in the text; that rule is `confirmed: false`.
- Research rows and eleven `TADWS07` lines in `docs/DECISIONS.md`, the brand lifting and the name's exceptions among them.

Deviations:

- Three files the brief does not list: `src/contacts.ts` (kept apart from `style.ts` for its size), `src/data/figures.json` and
  `src/data/contacts.json` (units, currencies, domains; Q41.302 wants no words in TypeScript and the frozen `TextRule` has no
  place for them). `src/match.ts` got three small shared functions; its matching is unchanged.
- `words.en.json` and `words.es.json` needed no change.
- "Address" is read as a web or email address: there is no code for a street address. A house number needs a proven claim.
- A figure inside words that are refused anyway ("#1") gets no second error. `claims.test.ts` expects one code there.

Known limits, for TADWS12: another brand in the plural or pulled apart ("Norvales", "Fit Harbor") passes; so does a domain spelled
letter by letter on Meta ("e x a m p l e . c o m"), and a Roman numeral written as one character ("Ⅷ").

Rule 14: no search beyond the brief, which rules out `libphonenumber-js` and `fast-check` for this step. Nothing copied, no new
dependency.

Skipped: none. UI deferred: none.
