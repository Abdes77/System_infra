STATUS: DONE

Verify: exit 0 (the step's test files by path and the three `--only` runs; no whole `pnpm verify`, as the brief says).

Done when:

- `match.test.ts`, `fee.test.ts`, `terms.test.ts`, `lists.test.ts`, `surface.test.ts`, with `size`, `words`, `imports` (and the older `docs`, `text`, `members`):
  `pnpm test packages/market/test/{match,fee,terms,lists,surface,size,words,imports,docs,text,members}.test.ts` (paths written out) gave `Test Files 11 passed (11)`, `Tests 526 passed (526)`.
  - `match.test.ts`: every case of `MATCH_CASES`; `whyMatch` non-empty exactly where `matches` is true, over the table and 2,000 generated pairs; the units of `usageBase` with half and just under half; the cut of `words`.
  - `fee.test.ts`: `FEE_NONE` over the range; three parts worked out by hand; exactly half; least and most; 1,000,000,000,000; each null.
  - `terms.test.ts`: the rule for later versions, `termsBytes`, SHA-256 of version 1, the first line, the eight points.
  - `lists.test.ts`: each list equals the literal, in order.
- Size printed by `size.test.ts`: `@erp/market bundled: 27277 bytes of 40000`.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0 (61 warnings and 45 infos, no error). `--only check`: exit 0, `check ok: ... selftest`.

Decided: `MarketFind.classKey` is `string | null` (the brief lets a listing leave the class unsaid only to not fit).
Decided: `words` takes the languages of a map in the order of their codes; `modelNorms` drops a model of which nothing is left (the parser already refuses one).
Decided: a usage amount that is not a decimal text gives no base; `feeOf` answers null for a fee above `Number.MAX_SAFE_INTEGER`.
Decided: `MATCH_CASES` comes with the exported type `MatchCase`. The terms text of version 1 is my wording of the eight points, marked as a draft for a lawyer.

Existing code: none searched; the rule, the fee steps, the terms and the lists are specific to this product.

Deviations: none.

Skipped: none.
