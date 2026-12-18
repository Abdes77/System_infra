STATUS: DONE

# TKNWS02 · Text helpers and the pure fact checks

## Done when

- `pnpm verify` exits 0: ran in full (in the background, logged to the scratchpad). The output ended with `verify: pnpm test ok in 642.4 s` / `verify: ok in 642.5 s`, exit code 0. In that run `packages/knowledge/test/extract.test.ts (16 tests)` and `packages/knowledge/test/text.test.ts (12 tests)` passed.
- `pnpm test packages/knowledge` passes with every case of item 3: `Test Files 8 passed (8)`, `Tests 83 passed (83)`. The item 3 cases are in these files:
  - `test/text.test.ts`: `slug`, `shortHash`, `comparable` (any script, Latin accents dropped, different words of a script stay different: कुल/कल and ضمان/ضمن), a German quote and an Arabic quote each found on their own page and not on another page, and `looksLikeInstruction` (the source's two assertions plus more).
  - `test/extract.test.ts`:
    - The source's two `verifyFacts` cases with the same fixture and assertions. The kept facts now also carry their quote.
    - The source's `moneyAmounts` cases, plus `€`, `£`, `EUR`/`GBP`/`CHF`, comma decimals, space grouping, a range (`€5-7k`, `1.000–2.000 €`, `€1,000 to €2,500`) and scaled amounts (`£2 million`, `€1.5k`, `$3 grand`).
    - Whole-word matching for quotes.
    - An instruction hidden in a title (`instruction`) and a two-word quote (`quote_not_on_page`).
    - A quote that is on the page with a price that is not (`figure_not_on_page`, € and $).
    - A German price kept or dropped by its figure.
    - An empty title (`empty`), a 501-character quote and a 201-character title (`too_long`), and a 497-character quote that is kept.
    - The thirteenth valid fact (`over_limit`).
    - Arabic facts.
- `pnpm check:no-crm-code` printed `no-crm-code ok: 952 files`. `pnpm check:licences` printed `licences ok: 771 packages`.
- `THIRD_PARTY.md` has rows for `text.ts` (TKNWS02 part), `extract.ts`, `extract.ts` (`moneyAmounts`, from `money.ts`), `test/extract.test.ts` and `test/text.test.ts`. Each row gives the source URL and branch, commit 5e75fe36…, "owner's own code" and the changes made. `docs/DECISIONS.md` ends with the brief's line and two more TKNWS02 lines.

## What was built

- `packages/knowledge/src/text.ts` now has `slug`, `shortHash`, `comparable` and `looksLikeInstruction`.
- `packages/knowledge/src/extract.ts` holds:
  - the constants `MAX_FACTS_PER_PAGE`, `MAX_WEBSITE_FACT_CONTENT`, `MAX_FACT_TITLE`, `MAX_QUOTE` and `MIN_QUOTE_WORDS`
  - the types `ExtractedFact` (with its quote), `DropReason`, `VerifiedFacts` and `PageForFacts`
  - the functions `quoteIsOnPage`, `moneyAmounts` and `verifyFacts`, with a zod schema whose category comes from `KNOWLEDGE_CATEGORIES`
- All of these are exported from `src/index.ts` by name.

## Deviations

- **`comparable`:**
  - It drops only the Latin, Greek and Cyrillic combining diacritics (U+0300–036F and their extension blocks) and variation selectors. Marks of other scripts stay inside the word, so a word is `[\p{L}\p{N}][\p{L}\p{M}\p{N}]*`. The brief said `[\p{L}\p{N}]` after dropping combining marks, but dropping every mark would make different Arabic or Indic words compare equal. This answers the reviewer's point about two different quotes comparing equal, and it is recorded in DECISIONS.
  - Scripts written without spaces (Chinese, Japanese, Thai) never give a three-word quote, so no fact from such a page is kept. This errs on the safe side and is recorded in DECISIONS.
- **`quoteIsOnPage`** matches whole words, using spaces around both texts. The source matched any substring, so a quote cut off inside a word passed there. This version is stricter.
- **`moneyAmounts`** keeps the source's idea and test cases but is rewritten:
  - It reads `€`, `£` and `$` before or after the amount, and an upper-case ISO 4217 code before or after it. The codes come from `Intl.supportedValuesOf('currency')`, except `ALL`, `CUP`, `SOS` and `TOP`, which are usually words.
  - It reads comma decimals and space, dot or apostrophe grouping. Without this, `149,00 €` and `199,00 €` both read as 0, and `1 500 €` read as 500.
  - Amounts are rounded to cents.
- **`verifyFacts`:**
  - It also checks the quote for instructions, since the quote is stored and shown.
  - A title over 200 characters is dropped (`too_long`) rather than cut, as the brief asks.
  - The duplicate key uses the title only, since the title can no longer be empty.

## Skipped

- No live checks apply: the step is pure code with no account.

## Rule 14/15 search and reuse

- Ported from the owner's repository (rule 15) at commit 5e75fe36b576617e6b0c1c77781239d5c18196c1:
  - `packages/knowledge/src/knowledge/text.ts`
  - `packages/knowledge/src/crawl/extract.ts`
  - `packages/ai/src/guard/money.ts`
  - the matching cases of `crawl.test.ts` and `guard.test.ts`
- I checked main for existing code. It has no `moneyAmounts`, `looksLikeInstruction`, `comparable` or `shortHash`. The `slug` in `packages/builder/src/schema-editor/model.ts` cannot be imported, because `@erp/knowledge` must stand alone (the imports test), and it has a different contract. There is no duplicate.

## UI deferred

- None: the step has no screen.
