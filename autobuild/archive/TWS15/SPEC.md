# Spec of track TWS15, early part: the owner's own site, plans and offers

Base: `main` at `1d94f40546`. The whole spec is `autobuild/archive/TWS15/SPEC-FIRST.md` (its "Rules that hold for every step" hold here); this page says what of it is built now and how it meets the code that exists. Design: `docs/design/part-45.md` sections 3, 5 and 9, `docs/design/part-42.md` 3.2, 3.3, 4.1. Feature key `sites.plans`, off. No migration.

**Not here (track TWS15B, brief in `autobuild/specs/TWS15B/SPEC.md`):** tests of prices. Q45.1502 (`armFor`), Q45.1503's `visitorToken` and `VISITOR_TOKEN_KEY`, KWS26's visits with tests and consent. They need TWS6 and TAB5. Nothing of it is stubbed.

## What exists and is used

- The price a visitor is told and charged: `signup.terms` and `signup.start` (`packages/server/src/procedures/signup.ts`). There is no `signup.quote`; wherever the old spec says so, `signup.terms` is meant.
- Which line of a plan is sold: `salePrice`, `offerPrice` (`billing/prices.ts`). Which offer applies: `soldTo` in `signup.ts`.
- Websites: `registerSiteLoader`, `makePage`, `checkSite`, `PartDef.entitlement` (`docs/HOWTO.md`, "Add a part to the sites").

## Decisions

- **W1 One rule, two callers.** The function of the websites may not bundle `packages/server/src/{auth,billing,procedures}` (check `deploy-build`) nor hold a payment key. So the rules that need neither move to `packages/server/src/plan-terms/` and are called by signup, billing and the websites. They are not copied.
- **W2 The mode of prices.** A line is of live or of test mode, and the websites have no Stripe key that says which holds. A setting that is no secret says it: `PLAN_PRICES_MODE`, `live` or `test`. Unset or anything else: test mode in a local environment (`localEnvironment`), otherwise no price is shown. Set wrongly, the site shows a price of the other mode; signup does not know what the site showed, so it shows its own terms before anything is confirmed and sells at no other amount. The setting is checked after each release.
- **W3 No price that cannot be read, and no card for what is not sold.** An offer whose own price cannot be sold, and a plan without a price that would have to be paid at once, are left out. A plan sold by its Stripe lookup key, a platform database that does not answer in time: no price, no total, a sentence that the price is shown at signup, and the link.
- **W4 Order.** The document holds headings and the order. `items: []` means every public plan in staff's order, so a new plan needs no new version. An item names a plan and, if wanted, the code of an offer. A code that gives nothing now is dropped from the card and from the link; a plan that only the offer opened is then left out.
- **W5 The anonymous visitor.** The site asks with an empty address. An offer for one address is seen only after signing in, at signup, which shows its terms before anything is confirmed.
- **W6 Left out.** That an offer leaves out parts of the plan is said, without naming them; signup names them before anything is confirmed.
- **Known limit.** Signup also reads the price at Stripe before it sells. If a price was archived or changed there, the site still shows our line and signup refuses. Nobody is charged another amount.

## Requirements

- **Q45.1501** The part `plans`, feature `sites.plans`, entitlement `staff`, asked by `checkSite` when a version is saved, and again at every showing by the page and by the loader `plans.current`. On a site of any other company nothing of it is shown, whatever its document says. Name, price, period, what is in it, trial and offer come from part 42's data at every showing.
- **Q45.1503a** The link to signup names the plan, the code of the offer that applies, and the seats when more than one is the fewest.
- **Q45.1504** What the page shows and what `signup.terms` answers with that link, asked at the same state of the data, are equal: amount, currency, interval, tax, days, card. In the cases: several lines of a plan, yearly, a second currency, tax inclusive and exclusive, an offer with its own price, with limited places, with a card, used up, paused, ended, changed. The page is never kept (`no-store`).
- **Q45.1505** `templates/sites/owner.json`, English and Swedish, a draft. No price, number or claim that is not in a fact. The company's address and e-mail are not known as facts: they stay empty, so that `checkSite` refuses the draft until a person filled them in.
- **KWS26a** 1,000 generated visits with offers and changes in between: 0 where the price shown and the price `signup.terms` answers with that link differ; 0 prices shown that could not be read.
