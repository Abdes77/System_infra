# Independent review of TWS15: prices and access

**Verdict: accept with conditions.** No way was found to make the page show a price, period, currency, tax wording, number of days or card rule that `signup.terms` does not answer for the same link, apart from the limits the track itself names (W2, W5, Stripe). No way was found to show the part to a company without `staff`. What signup charges did not change. There is no MUST.

**Condition:** finding 1 is repaired before `sites.plans` is switched on for the live site. The key is off, so the branch may be merged first.

Read and run at `74a9a7d873` (the code is that of `a5f3a5b787`), against `1d94f40546`, without what came with main (`9b0cbaafe0`). No code was changed.

## Findings

### 1. SHOULD: when the tables of plans or offers hang, other companies' websites in the same process fail too

- **Where:** `packages/server/src/sites/plans.ts`, `AT_ONCE = 2`. The website process has two connections to the platform database (`apps/site/server/index.ts`), and one reading takes both.
- **Example, measured:** `platform.trial_offers` locked, everything else of the platform healthy, and one visitor who keeps loading the price page. Every statement then holds a connection until its 2 s limit, and the question whose website a host is waits behind it.

| Other company's website, asked meanwhile | Nobody on the price page | One visitor on it | 50 visitors on it |
| --- | --- | --- | --- |
| Nothing of it kept by the process | 637 of 637 answered 200, p50 15 ms | 5 of 6 answered 503, after 2 s | 5 of 6 answered 503 |
| Its status kept as usual (10 to 30 s) | not measured | 1 of 206 answered 503, 2 took over 0.5 s, in 25 s | not measured |

- **What softens it:** the hosting network goes on showing a page it has kept (`stale-if-error`). A site not kept there, a form or a private link fails.
- **Smallest repair:** one place for the whole process through which every statement of `askedUntil` goes, so that one connection is always left for the other websites. The door does this already (`doorPool` in `packages/db/src/platform-api.ts`: all connections but one).
- `AT_ONCE = 1` alone is not enough. Tried: with one section on the page all 452 visits to the other site were answered 200, but with two different `plans` sections 3 of 5 were 503 again, for each section has a reading of its own. One visitor of 12 offers then waits about 190 ms instead of 128 ms.
- **Test to add:** two sections, a table that hangs, and another company's site that is answered.

### 2. SHOULD: nothing tests that two different sections do not share a reading

- **Where:** `packages/server/src/sites/plans.ts`, `reading(JSON.stringify(items), …)`. The code is right.
- **Example:** with the key replaced by one fixed value, two sections of one page, or visitors of two pages at the same moment, would be given the same cards, those of the other section. All 231 tests that were run stayed green.
- **Smallest repair:** one test with two `plans` sections of different items on one page, each compared with its own link.

### 3. Low: a price can be up to 2.5 s old

- **Where:** the same shared reading. A visitor who comes while one is under way gets what it read before.
- **Example, measured:** the price went from 9 to 12 EUR, and a visitor who came 1.0 s later joined a slow reading and saw 9 EUR. The next visit showed 12 EUR.
- No reading outlives `PLANS_WAIT_MS`. Signup shows its own terms and refuses a start at others (`terms_changed`). No repair needed.

### 4. Low: nothing but a person notices a `PLAN_PRICES_MODE` of the other mode

- **Example:** `test` on the live site shows the price of a test line. Signup shows and sells its own price.
- Known (W2) and in `docs/HUMAN_TODO.md`, which asks for a look after each release. Missing or misspelled, the setting shows no price outside a local environment. No repair needed now.

### 5. Low: on a test deployment (`DEPLOY_MODE` set) the page would link to a signup that refuses everybody

- By reading only: `signup.terms` answers `self_signup_off` there. Smallest repair: a line in `docs/RUNBOOK.md`, or no link in that mode.

### 6. Low: the entitlement in the key of the kept pages has no test

- **Where:** `packages/server/src/sites/pages.ts`, the filter with `mayShow` in the key. Without the entitlement there, all tests pass. It has no effect today, because a page with the only such part is never kept. It would matter for the first part that has an entitlement and no live loader.

## Tried, and it held

1. **Page against `signup.terms` of the page's own link.** 195 tests of the track were run first and passed. Own throw-away cases:
   - a monthly, a yearly and a second-currency line taken out of use one after another, beside an offer that keeps the price of a retired line;
   - a plan made non-public, then retired, between two visits;
   - two sections on one page (amounts, links, and no id twice);
   - a code written in capitals.
2. **Old prices.** The loader is live, so a page with the part is `no-store`, without an ETag and without the network's header, and neither the page nor its cards are kept in the process. A private preview makes its page anew. Switching the entitlement off or on shows within 20 s, and the page kept without the part is not served in place of the one with it.
3. **Access.** Saving, the live page, the preview and the loader each ask by themselves, so a version written earlier shows nothing once the entitlement is gone. `staff` comes only from an override that staff set; `plans.setFeature` refuses it for a plan. The database role of the client app and the websites has no right at all on `platform.tenant_overrides` or `platform.plan_features`, and may run no function that writes them (asked of the test database).
4. **The moved rules.** Each function was compared with `1d94f40546`. The conditions, their order and the answers are the same. The mode is now handed in, `null` for none, with the same result. Main changed none of these files meanwhile.
5. **Hostile words.** Markup in the name, description and title is shown as text. A section in the database whose keys could not have been saved is not shown at all. The address of signup is made with `URLSearchParams`.
6. **What a showing costs and a rush.** One process with the limits of the live one, on this machine.

| Statements on the platform for one showing (the gate's own not counted) | |
| --- | --- |
| 1 plan | 3 |
| 12 plans | 25 |
| 12 codes that give nothing | 61 |
| 12 offers with a card for several users | 97 |
| 12 plans that only an offer opens | 205 |

| For 5 s | Showings | p50 | Plan statements a second | Another company's site, p50 / p95 |
| --- | --- | --- | --- | --- |
| Nobody | | | 0 | 18 / 21 ms |
| 1 visitor, 12 offers | 39 | 128 ms | 777 | 21 / 43 ms |
| 100 visitors, 12 offers | 900 | 608 ms | 164 | 23 / 537 ms |
| 100 visitors, 3 plans | 3,300 | 133 ms | 52 | 293 / 453 ms |

   All were answered 200, every page with its prices. Visitors at the same moment share a reading, so more of them ask the database less; what slows the other site then is the work of making pages. `signup.terms`, asked in the same process and on the same two connections, which is worse than live, stayed below 0.7 s. A platform that hangs is answered in about 2 s, without a price and with the plain link.
7. **What is charged.** `signup.start`, the stored price and the Checkout are unchanged but for where the rules are imported from. Nothing the page shows is read by signup.

## Planted faults

17 in the real code, one at a time, each put back. 13 were found by the tests of the websites, of `plan-terms` and of the part.

| Fault | Found |
| --- | --- |
| The loader asks for no entitlement | yes |
| The page asks for no entitlement | yes |
| Everybody has `staff` when saving | yes |
| The loader is not live, so pages are kept | yes |
| The year before the month | yes |
| An offer with a price of the other mode sells at the plan's price | yes |
| A plan that is not sold gets a card | yes |
| The link without the users | yes |
| A dead code stays on the card | yes |
| No mode counts as test | yes |
| The two tax sentences swapped | yes |
| The two card sentences swapped | yes |
| Six cards at once | yes |
| An offer for the whole plan opens a plan that is not public | only by `packages/server/test/signup/last-place.test.ts` (2 failures) |
| One reading for all sections | **no**, finding 2 |
| The entitlement left out of the key of kept pages | **no**, finding 6 |
| A shared reading may be joined at any age | no; the deadline of the reading sets the same limit |

## Not settled

- How many processes the hosting starts in a rush. Each may hold two connections to the platform database, which signup uses too, and price pages are never kept by the network. One process was measured here. Look at the connections when the site is first shown to many.
- That the real hosting network keeps nothing that says `no-store`; only our headers were looked at.
- KWS26 was not run again, as it writes to the log of measurements. Neither were the whole `pnpm verify` and the check of the built website function (`deploy-build`); the test of what `plan-terms` loads passed.
- Prices at the real Stripe: everything here ran against the stand-in.
