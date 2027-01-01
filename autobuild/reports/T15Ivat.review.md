VERDICT: APPROVED

Independent review of 217c6bc361 (a credit note may not close an invoice while VAT stays uncredited) and 5485a19674 (what a screen learns while the invoicing part loads or cannot be loaded). No finding blocks; all are texts.

## 1. The credit rule: holds

- **No order of accepted credits closes an invoice with VAT left.** `creditedColumns` (`packages/server/src/invoicing/post.ts:920`) closes by `complete` or by the total, and by nothing else. The credit that uses a row up takes the rest of its tax (`amounts.ts`, `after === whole`), so `complete` leaves none; the total is now refused while any row has tax left, judged row by row, so +5 and -5 of two rates do not cancel out.
- **Nobody is trapped.** While an invoice is open, the money left is above 0 (or the invoice is one of 0), and all that is left credited together has exactly that amount, uses every row up and passes. Lines can always express it: one line per code with what is left as its price, negative for a discount.
- **Own random search** (script outside the repository; lines through `calculateDocument`, 1 to 7 lines, 7 pairs of category and rate, several lines per rate, negative lines, discounts with VAT, totals of 0, credits aimed at the exact total): 46,113 invoices, 4,720 of them of 0. The rule refused 50,347 credits. Closed in full 14,283, at the total with rows left 1,169. Closed with VAT left: 0. All that is left refused, tried before every step: 0. Credited above the total: 0. Refused on an invoice without a negative row: 0. In 34,030 steps a row had its tax used up early by rounding; none of them was trapped.
- **Invoices below 0** are refused at posting (`total_negative`); one of 0 takes only credits of 0 and closes only when complete, as before.
- **Credits posted before the rule:** an invoice they closed stays closed (`fully_credited`). One still open is in a state the new rule could have led to as well, since the rule refuses only the closing credit.
- **Drafts:** `credit.ts` makes the draft of all lines and asks no amounts; unchanged. `recalc.ts` empties the totals and tax rows of such a draft, `calculate.ts` names the issue at `total`, both as for `credit_exceeds`.
- **Two at once:** the posting locks the invoice and reads its credit notes again under the lock before it computes, so the second is judged with the first.
- **What the refusal tells:** nothing new. `calculate` answers `FORBIDDEN`, and the posting `hidden_field` (or `credit_mismatch` for an invoice they may not read), before the code is shown. Emptied totals of a draft are the same sign `credit_exceeds` already gives.
- **Tests:** two expectations changed, both for an exact total with VAT left, which is the decided rule. The boundary is still tested a cent below and a cent above, and the closing with the discount was added. With the rule off, 2 tests of `amounts.test.ts` are red; with every partial closing refused, 1; without the exception for 0, 1 of `credit.test.ts` (none of `amounts.test.ts`).

## 2. The loading of the invoicing part: holds, one sentence is too strong

- The four hooks suspend and throw `BlockChunkError`; the changes reject with `noAnswer: false` and send nothing (`live/later.ts:18`, `RuntimeDataProvider.tsx:1804`).
- `data/index.ts` imports only types of `invoicing.ts` now; nobody else used the constant.
- The new tests go red when broken: without `noAnswer` 1, without "one ask for two presses" 1, without the question whose change it is 1, with a failed load never tried again 3, with a static import of the code in `index.ts` 8.

## Findings

1. **LOW: "Without the member nobody knows" is not true of a refusal.** `packages/blocks/src/hooks.ts:833`. A refusal by the server (`VALIDATION` with its `issues`, `FORBIDDEN`, `CONFLICT`) comes without `noAnswer` too, and then it is known that nothing was done. A screen built by the words would say "it may have been recorded" after a plain refusal. Say: without the member, a code of the server's refusal means it was not done; `UNKNOWN` and a failure of the server leave it open, and so does `UNAUTHENTICATED` after another person signed in.
2. **LOW: the question to the owner contradicts itself.** `docs/OPEN_QUESTIONS.md:287` still says "Default (as built): it is allowed and nobody is told" and "*as built*: nothing", and at its end that the refusal is built. Put the built default first.
3. **LOW: the text names one way out of two.** `packages/i18n/locales/en.json:8927`. It is right, and its advice always works. "All the money of the invoice" is, after an earlier credit note, all that was left of it; and the person may also credit less. Optional.
4. **LOW: a comment is less exact than the code.** `packages/server/src/invoicing/post.ts:917`: rows "without VAT" can also be rows of a VAT rate whose tax rounding has used up (903 of the 1,169 closings above, with tiny amounts). Their net then stays uncredited while no VAT does; that is the decided rule. Say "rows with no VAT left". The line, and line 2 of `loaded-later.test.tsx`, are also longer than the rest.
5. **NOTE: the hooks of the invoicing part have no test of their own for a failed load;** `packages/runtime/test/live/later.test.tsx` tests the layer they all use.

## Run

`amounts.test.ts` 40, `credit.test.ts` 57, `loaded-later.test.tsx` 11: green. Type check of `packages/server` and `packages/runtime`: clean. Every trial edit was undone.

## Not checked

`pnpm verify`, the browser suites, the size of the first load, the built app; the text on a screen (none shows it yet); the amounts in the base currency; two postings of this very refusal at once against the database (read only; `credit.test.ts` has the same case for `credit_exceeds`); whether an accountant agrees with the rule.
