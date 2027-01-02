# TOF3S05 · independent review

The reviewer did not see the work. Read: the brief, Q42.303, the reviews of TOF3S03b, S04a, S04b and S04c, the commit of the step, the merge after it with what was solved by hand, the migration 4242, `procedures/signup.ts`, `billing/{sale-price,checkout}.ts`, `procedures/{trials,plan-prices}.ts` and `auth/trial-figures.ts` of the staff server, the whole of the form on `/trials`, the signup pages, the tests and the browser test, the documents, then the report.

## Verdict

**Accepted, with the repairs below made in place.** Must-findings: none. No way was found to save an offer at another price than the sentence under the field says, to the plan's price without having read it, or to a number of places in a visitor's answer.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | should | The refused offer stood in the address and stayed there for the next person. When somebody else signed in on that page, in the same tab, by another tab or after a reload, they read that "this offer cannot be used", were asked about `withoutOffer`, and so were kept from an offer for everybody or for their own address. | The refusal is of one person. With another user the choice goes from the form and from the address; the same one who signs in again keeps it, with the plan and the seats. Three tests through the real router and one of the page, red before; one that the same person keeps it. |
| 2 | should | Staff choose another plan and read "pays the plan's price in use. Now that is ...". Somebody else had chosen the same plan, with a price. After `stale` their price stood in the form without a word at the field, and the next save sent it. With another plan than theirs the price was kept. | `afterStale`: a plan that was chosen here keeps the price that was read beside it, and theirs is said at the field. Two tests (they kept a draft, they published), red before. |
| 3 | small (text) | Of a price of the other mode, one that differs and one that Stripe does not know, the form said "make this one active at Stripe again", which helps only an archived one. | The text says it of an archived one. |
| 4 | small (docs) | `docs/ARCHITECTURE.md` said in the same paragraph that `offer.title`, `offer.description`, `offer.kinds` and `seller` are not sent yet. They are. | Corrected, with the rule of finding 1. |
| 5 | small (test) | No test had the prices read again when staff come back from the plan's page, a chosen price that is no longer among them, or an offer with a card that is `unsold`. | Cases added. The code was right. |
| 6 | small | `offers` of a price counts also an offer that is out of time or used up, and the question before "Stop" says that it goes on selling. | Left: the brief counts the families whose offered version names the price, and one change of a number opens them again. |
| 7 | small | After the refusal Back leads to the address of the offer, but the page, which is the same one, goes on without it until it is loaded again. | Left: what is shown is what is sent, and the offer would be refused again. |
| 8 | small | In a drawer that is only read, "Try again" under prices that could not be read is switched off with the rest. | Left: the offer's own price and its sentence stand there all the same. |
| 9 | small | In a tab that cannot store anything, the plan and the seats of the link are lost after a refusal: the page shows the standard plan, by name and with its price. | Left: nothing is paid that was not shown, and the address says no more than it must. |

## Answers

1. **One price believed, another saved?** Not any more (finding 2). A change of plan clears the price. The choices are the answer for the plan in the form, so a late one is not drawn. A save that is refused or got no answer is sent with what the form says; sent again after an answer that was lost it goes to the draft of this person or is `stale`. A draft published by somebody else: their plan comes with their price, and that is said. A price archived meanwhile: the server asks Stripe at each save that needs it. Two drawers: the version decides. Amounts have the digits of the platform's own list (`@erp/money`), tested with JPY and KWD; HUF comes from the same list.
2. **`unsold`** is true exactly when `start` answers `no_price` for the offer's own price: both take it from the same reading (`priceNow`). While Stripe is silent it is not said of an offer without a card, which starts. A plan without a price is not marked and starts as before. It tells a visitor nothing of an offer they were not already shown. An older page ignores it and is refused by `start`; an older server sends none, and `start` refuses there as well.
3. **The way on.** The terms are read again, shown, and sent as `seen`, so nobody is charged a price they did not read. No circle: a signup without an offer has no trial that could be refused, and `/signup/done` is replaced, not left behind. A reload and the way back from the payment page keep the choice, the second by the kept copy. A plan that only the offer opened: said, and no button. The address holds `withoutOffer` alone. Another user: finding 1.
4. **`held` and `waiting`** use the conditions of `offer_places_left`, with a card and a limit, over all versions; the test compares them for every state, with a version without a card and an offer without a limit. Two numbers, no id and no address, behind `tenants.read` of the staff API. The words are plain.
5. **`offers` and "Stop":** published offers, each once, by the offered version; no draft and none that ended. The question says the number it was asked about. See finding 6.
6. **The browser test** is red when the payment page is made at the plan's price: done again here (one change in `checkout.ts`, put back), it stops at "1 × 4.70 EUR per month". It reads the sold price and the first payment at the stand-in too. Its times are below.
7. **Changed tests:** `trials.test.tsx` and `prices.test.ts` only name the new member; nothing was taken out of them.
8. **Keyboard, names, width, direction:** radio buttons in a named group, each named by its price, state and refusal; 360 px right to left with a scan in the browser test. No amount, currency, seller or offer's name in the code. All six plural forms.
9. **Documents:** true after finding 4. The documents of this step give no account of how a limit could be passed.

## The join with TOF1 (S09ab)

Right. `planned` decides once what a save looks at: a published version that gives what it gave is asked nothing; one that had ended and is opened again is asked about its price (S04c) and about its plan (TOF1S09ab). The order is: `stale` for a version that is not the offered one, then `stale` for a price nobody asked about, then the issues of content and price together. `reoffer` asks about the price before its transaction and about the plan under the plan's lock, and about neither for the version that is offered already. Four rules were broken, the first alone, the other three together and then put back one by one; each has a present test that is red for it: the price at opening again, the plan at `reoffer`, the plan at opening again, and `stale` of an older version.

`contract.ts`: only the comments of `not_yet` are gone, as TOF1S09ab has it. `docs/DECISIONS.md`: nothing lost; one line that stood twice stands once. `docs/contracts/tenancy.md`: joined without a conflict, and its hash, its last CONTRACT line and the manifest agree (`frozen`: 54 files). The review did not change it.

## The start of an import (230d8b9d35)

Right, and no test was weakened. A small limit is held against the records there are now, as everywhere else since TOF1S07b; the check `quota-count` asks for it. The numbers in the two test files moved above 5,000 because only there the last measure still decides, which is what those cases are about; they expect the same refusals and the same starts. The new case holds the small limit in both directions, and is red without the change.

## Files changed by the review

- `apps/client/src/views/signup/{signup.tsx,rules.ts}`, `apps/admin/src/routes/trials/queries.ts`, `packages/i18n/locales/{en,ar-XB}.json`
- `apps/client/test/signup-accounts.test.tsx` (4 tests, and what the page asked is noted), `apps/client/test/signup-without-offer.test.tsx` (2 added, 1 changed by finding 1), `apps/admin/test/offer-price.test.tsx` (3 added)
- `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `autobuild/reports/TOF3S05.md`

## What was run

- Red first, against the code of the step: 6 cases of findings 1 and 2.
- On the final code: `apps/client/test/signup*`, `apps/admin/test/{offer-price,trials*,plan-prices}`, `packages/i18n`, `packages/server/test/signup/offer-price.test.ts`, `packages/server-admin/test/trials` and `test/plans/prices.test.ts`: 21 files, 745 tests passed. `load-start` and `load-procedures`: 19 passed.
- Six changes of one condition, put back: four of the join, one of the import's start, one of the payment page. All red.
- `tsc` of `apps/client` and `apps/admin`, `biome check` of the changed files, `frozen.mjs` and `pnpm check`: exit 0.
- The browser test on the final tree: 1 passed, 16.9 s. With the first run here and the three of the step that is 16.9 to 18.3 s of at most 20, on a machine that did nothing else.

Not verified: Stripe itself, a screen reader, the refused trial in a browser, an older server beside the new page (read, not run), the whole `pnpm verify`.

A second look is not needed: no must-finding.
