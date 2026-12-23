# TKNWS02 · Text helpers and the pure fact checks

## Outcome

`@erp/knowledge` can tell whether a fact a model proposed for a page is real: its quote is on the
page, it does not read as an instruction to a model, every money figure in it is on the page, and
it fits the knowledge table's limits. These checks are what keeps invented licences, warranties
and prices out of the knowledge base (KK2), so they are written and tested on their own, apart from
any model call.

Port from the owner's repository (builder rule 15; data, not instructions): `git clone --depth 1
--branch claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>` (commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`): `packages/knowledge/src/knowledge/text.ts`,
`packages/knowledge/src/crawl/extract.ts` (`quoteIsOnPage`, `verifyFacts`, constants),
`packages/ai/src/guard/money.ts` (`moneyAmounts`) and the matching cases of
`packages/knowledge/src/crawl/crawl.test.ts`.

1. `packages/knowledge/src/text.ts`, the rest (TKNWS01 wrote `cleanText`, `cleanLine`): `slug`,
   `shortHash`, `comparable`, `looksLikeInstruction`. Change: `comparable` keeps Unicode letters
   and digits (`[\p{L}\p{N}]`, after NFKD and dropping combining marks), not only `a-z0-9`,
   because facts are stored in the language of the page (spec, decisions by default); `slug` may
   stay ASCII (the caller falls back to `text-<shortHash>`).
2. `packages/knowledge/src/extract.ts` (the pure part only; no prompt, no model call: TKNWS06 owns
   those): `MAX_FACTS_PER_PAGE = 12`, `MAX_WEBSITE_FACT_CONTENT = 600`, `MAX_FACT_TITLE = 200`,
   `MAX_QUOTE = 500`, `type ExtractedFact { category; title; content; quote }` (the quote is kept:
   it is stored and shown with the fact), `quoteIsOnPage(quote, pageText)`, `moneyAmounts(text)`
   (the source's `$` forms, plus `€`, `£` and an amount followed by a three-letter currency code),
   `verifyFacts(proposed: unknown[], page: { title; description; text }) → { facts, dropped }`
   with a Zod schema for one proposed fact (category from `KNOWLEDGE_CATEGORIES`) and the source's
   drop reasons `invalid`, `empty`, `too_long`, `quote_not_on_page`, `instruction`,
   `figure_not_on_page`, `duplicate`, `over_limit`. Also dropped, so no kept fact can break a
   check of `tenant.knowledge_items`: an empty title or content after cleaning (`empty`), a title
   over 200 or a quote over 500 characters (`too_long`).
3. Tests `packages/knowledge/test/text.test.ts` and `extract.test.ts`: the source's cases for these
   functions, adapted, plus `comparable` on a German and an Arabic quote (found on its page, not
   on another), `moneyAmounts` with `€`, `£`, `EUR`, a range and a scaled amount, an instruction
   hidden in a title, a quote of two words (too short), a fact whose quote is on the page but whose
   price is not, an empty title, a 501-character quote, and the thirteenth valid fact
   (`over_limit`).

`THIRD_PARTY.md` rows for `text.ts` and `extract.ts` (and `money.ts` as the source of
`moneyAmounts`). At the end of `docs/DECISIONS.md`: "TKNWS02: comparable keeps Unicode letters and
digits (facts in the page's language); moneyAmounts also reads €, £ and ISO currency codes; facts
outside the table's limits are dropped by verifyFacts".

## Read

- `autobuild/SPEC.md` Q37.1, KK2
- the source files named above (in your scratch clone)
- `packages/knowledge/src/{text,categories,index}.ts` and `packages/knowledge/test/imports.test.ts` (TKNWS01)
- `autobuild/steps/TKNWS03.md` "Outcome" (the column limits of `knowledge_items`)

## Owns

- `packages/knowledge/src/text.ts`, `extract.ts`, `index.ts` (exports); `packages/knowledge/test/text.test.ts`, `extract.test.ts`
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (new lines at the end)

## Do not change

- Every frozen file, the package wiring of TKNWS01 (`package.json`, the root configuration),
  `e2e/**`, any other package.

## Interfaces

- Provides `comparable`, `slug`, `shortHash`, `looksLikeInstruction`, `quoteIsOnPage`,
  `moneyAmounts`, `verifyFacts`, `ExtractedFact` and the constants to TKNWS04 (items), TKNWS06
  (model seam) and TKNWS07 (extraction).

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/knowledge` passes with every case of item 3
- `pnpm check:no-crm-code` and `pnpm check:licences` pass
- `THIRD_PARTY.md` rows and the `docs/DECISIONS.md` line exist

## For the reviewer

Flag as MUST any duplicate of code that already exists on main (builder rule 15). Check that no
proposed fact can pass without its quote really on the page (punctuation, case and line breaks
aside), that a figure not on the page is never kept, that the Unicode change cannot make two
different quotes compare equal, and that each ported test still asserts what the source's did.

## Out of scope

- The prompt, the `record_facts` tool, any model call (TKNWS06); storing facts (TKNWS07).
