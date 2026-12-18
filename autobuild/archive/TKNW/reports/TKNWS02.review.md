# TKNWS02 review: text helpers and the pure fact checks

## Problems found and fixed

1. **A stored quote could show a price that is not on the page. Serious (KK2).**
   - `quoteIsOnPage` compares words after `comparable`, so `1,200` becomes the two words `1 200`. A quote such as `200 dollars per roof` therefore counts as on the page when the page says `Repairs cost 1,200 dollars per roof`.
   - `verifyFacts` checked money figures only in the title and the content. A fact whose content has no figure kept that quote, which is stored and shown with the fact. I confirmed this with a probe before the fix.
   - Fix: in `packages/knowledge/src/extract.ts`, `verifyFacts` now runs `moneyAmounts` over the title, the content and the quote.
   - Test: `packages/knowledge/test/extract.test.ts`, "drops a fact whose quote shows a figure the page does not have". The quote `200 dollars per roof` is dropped (`figure_not_on_page`) and the full quote `Repairs cost 1,200 dollars per roof` is kept.
2. **A range could create a figure the page does not state. Minor.**
   - `moneyAmounts` gave the second end's scale to the first end of every range. So `$500-7k` read as 500,000 and 7,000, and a fact claiming `$500,000` would have passed the figure check on such a page.
   - Fix: the first end takes the second end's scale only when the first number is not larger than the second (new helper `scaleOfFirst`). `$5-7k` and `from $5 to 7 thousand` still read as 5,000 and 7,000, as in the source's tests.
   - Test: three new assertions in "reads a range and a scaled amount": `$500-7k`, `500-7k €` and `$500k-7m`.
3. **Records.**
   - The `THIRD_PARTY.md` row for `extract.ts` now says the quote is also checked for money figures.
   - I added one "TKNWS02 review" line at the end of `docs/DECISIONS.md`.

## Checked, no change needed

- **No duplicate code (rule 15).** Main has no `moneyAmounts`, `looksLikeInstruction`, `comparable`, `quoteIsOnPage` or FNV hash outside `packages/knowledge`. `@erp/knowledge` must stand alone, so nothing could have been reused.
- **Ported code against the source at commit 5e75fe36.** I compared `text.ts`, `extract.ts` and `money.ts`:
  - `slug`, `shortHash` and `looksLikeInstruction` are unchanged in logic.
  - The source's `verifyFacts`, `quoteIsOnPage`, `looksLikeInstruction` and `moneyAmounts` test cases are all there, with the same fixtures and the same assertions. Kept facts now also carry their quote.
- **A fact cannot pass without its quote on the page.** Every path to `facts.push` goes through `quoteIsOnPage`. It needs at least three whole words, which is stricter than the source's substring match. Empty quotes and quotes of punctuation only are refused.
- **The Unicode change to `comparable`:**
  - Only Latin, Greek and Cyrillic diacritics and variation selectors are dropped. Arabic and Indic marks stay inside the word, so कुल/कल and ضمان/ضمن stay different.
  - Accents being ignored ("Dächer" equals "Dacher") is what the brief asks for.
  - Known leftover from NFKD, which the source has too: a superscript digit becomes a normal digit, so `10²` compares as `102`. I left this, because the brief prescribes NFKD and it does not affect money figures.
- **Table limits.** Kept facts have a non-empty title of at most 200 characters, content of 1–600 and a quote of at most 500. The lengths are JS UTF-16 lengths, which are never smaller than PostgreSQL's `char_length`, so no kept fact can break a check of `tenant.knowledge_items` (TKNWS03).
- **Every case of item 3 is tested:** German and Arabic quotes, €/£/EUR, a range, a scaled amount, an instruction in a title, a two-word quote, a price not on the page, an empty title, a 501-character quote, and the thirteenth fact.
- **Scope.** No prompt, no model call, no UI, and no frozen contract file changed (the step changed none). The package wiring is untouched.
- **Licences.** All copied files are the owner's own code, each with a `THIRD_PARTY.md` row. Nothing is copied from n8n or the SPEC section 4 projects.

## Commands run after the fixes

- `pnpm test packages/knowledge`: 8 files, 84 tests passed.
- `pnpm check:no-crm-code`: ok, 952 files.
- `pnpm check:licences`: ok, 771 packages.
- `pnpm lint`: no errors.
- `pnpm verify`: `verify: ok in 644.9 s`, exit 0.
