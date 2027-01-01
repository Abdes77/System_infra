# TOF2S05: review

Reviewed: `git diff 980d77db7a f821316015`, with `plans.price*` in `packages/server-admin/src/procedures/plan-prices.ts`, `src/prices/{make,adopt}.ts`, `src/auth/plan-tenants.ts`, `salePrice` in `packages/server/src/billing/prices.ts`, migration 4220 and `page-parts.tsx`. The commit touches none of the paths the builder was not allowed to change, and no frozen contract file. Nothing was copied, so `THIRD_PARTY.md` needs no row. I also looked at pictures of the section, the form and the questions at 1280 px, and of the section and the "Stop" question at 360 px right to left.

One "Done when" item did not hold when I measured it: the browser file took more than 10 s (see "Open").

## Problems found and repaired

### 1. The question before "Put in use" said who gets the new price, and it could be false (high)

It always said "New customers and companies that change to this plan get the new one". The server sells a plan at one price only: in the plan's sale currency, and per month before per year. So with a monthly price in euros in use, a price made by mistake in dollars, or one per year, reaches nobody, and the page said the opposite. This is the wrong currency that passes unnoticed.

Now the page works out the price by the server's rule (`soldTo` in `prices.tsx`):

- The question says "do not get it. They get ..., which stays in use" where that is so. Where new customers had another price until now, it says "So far they get ...".
- "Stop" of one of several prices says which one new customers get then.
- With several prices in use, the section says which one new customers get.

### 2. While today's price held, the question said that no price was in use (medium)

With a draft and the plan still sold at today's price, the line for the old amount read "No price of this currency and interval is in use now". It now says today's price, or why it is not known. The server still refuses with `take_over_first`.

### 3. "N companies keep their price" left out those whose price is not noted yet (medium)

After a takeover of a plan with 12 paying companies it read "0 companies keep their price. So do 12 more companies ...". N now counts them too: "12 companies keep their price. For 12 of them it is noted here at their next payment."

### 4. An older read could stand over the answer of a change (low)

A read under way when a change was answered could come back later and draw the prices of before. It is now dropped first. The same holds for the read after a refusal.

### 5. The focus was lost after a refused takeover or "Finish" (low)

When the newest prices took the button away, the focus went to nowhere, and on a phone the reason could stand outside the window. The focus now goes to the section's title, with the reason near it.

### 6. Two small untrue sentences (low)

- "100.5" refused in yen stayed marked as not exact after the currency was changed to euros. The mark now goes with the currency.
- Without a payment key, the lines stood under "These prices belong to the other mode", though there is no present mode. The sentence is left out then.

## Tests

`plan-prices.test.tsx` has 61 tests (50 before). With the repair of 4 or of 5 taken out, its new test fails; the code was put back. For 1, 2, 3 and 6 I did not do that.

Two assertions of the builder's tests changed, because what they stated was the fault of 3 and the missing sentence of 1: the count in the question is 7 and not 4, and the sentence about who gets the price is compared whole.

`docs/DECISIONS.md` has a line `TOF2S05 (review)`. `ar-XB.json` was made anew with `pnpm i18n:test-language`.

## The questions of the brief

- **What is paid now, what changes, for whom not:** clear after 1 to 3.
- **A missing zero:** the form says how it reads the amount, and the question has both amounts. Nothing warns of a large difference.
- **The wrong mode:** it stands in the heading, the form's title and both questions. Lines of the other mode have no button.
- **What the question says is what is sent:** yes, the line and the version of the answer it was drawn from.
- **Would the browser file go red without the section:** yes, its first wait is for the section's box with today's price. Read from the file, not tried.

## Open

- **Browser time: above 10 s here.** `e2e/admin/plan-prices.spec.ts` passed each time, in 10.7, 11.7 and 12.1 s, and later on the quiet machine in 14.8 and 14.1 s. The builder measured 9.5 to 9.9 s. The page is not the cause of the difference: a copy of the file with time stamps took 13.2 and 12.5 s with my version of the page, 13.6 and 13.1 s with the builder's. About 5 s of it are the four accessibility readings, which the brief asks for, so I cut nothing. The GitHub run should be looked at for this number.
- In the right-to-left test language an amount inside a sentence can be torn apart ("US$ (USD)" away from "14.00"). The test language writes Latin letters from right to left; I did not check a real Arabic text, and there is none yet.
- While today's price holds, "Put in use" can be pressed and is always refused with the reason. I left it, as the brief gives the words for that refusal.
- `soldTo` repeats the rule of `salePrice`, and no test ties the two together. An answer of `plans.prices` that names the line would be better; the contract was closed to this step.

## Checks

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | each exit 0 |
| `node tools/checks/frozen.mjs`, `node tools/checks/e2e-gate.mjs` | each exit 0 |
| `pnpm vitest run apps/admin packages/i18n` | 66 files, 1957 passed |
| `pnpm test:e2e` with `plan-prices`, `plans` and `plans-billing` of `e2e/admin/` | all passed |

The whole `pnpm verify` was not run, as the brief says; the GitHub run after this review has to show it. Not run by me: `e2e/admin/plans-offers.spec.ts` and `e2e/a11y/staff-care.spec.ts`, which the builder ran. The pictures came from a temporary browser file, which is deleted. No server is left running.
