# Spec of track TWS15B: the owner's own site with tests of prices

Follow-up of TWS15, whose early part shows plans and offers without tests. Needs TWS6 (tests of sites) and TAB5 (tests of prices) in `main`. Branch `claude/final-build-tws15b`. No migration expected. Feature key: `sites.plans`, which exists.

Read: `autobuild/archive/TWS15/SPEC.md` (what is built and decided), `autobuild/specs/TWS15/SPEC.md` if it is still there, `docs/design/part-45.md` section 9, `docs/design/part-43.md` 10.4 and D15.

## Requirements

- **Q45.1502 The version.** With consent, `armFor({ kind, subject, unit: 'visitor:<id>', act })` for each plan, price and offer shown; without consent the version in use, not counted. The place for it is the loader `plans.current` (`packages/server/src/sites/plans.ts`), which today asks the shared rules of `packages/server/src/plan-terms/`. The rule stays one: `signup.terms` has to choose by the same call. How the code stands (TWS15S06), and what that asks of this track:
  - **A loader is not told who the visitor is**: `SiteLoader.load(site, section, language)`. Who it is says `visitorOf(request, site)` (`sites/visitor.ts`, filled by TWS3 with the consent); it has to be handed down through `makePage`. A preview has no visitor.
  - **Visits at the same moment share a reading, under the key `JSON.stringify(items)`.** With tests the key must also say which arm each visitor has, or one sees the price of another. The page itself is never kept (`no-store`, live loader); that stays.
  - **Every statement on the platform database goes through `inTurn`**, one at a time in the process, from the share of the door, 1 s each, so that the other companies' sites keep a connection; after one without an answer nothing is asked for 5 s, and the page has no cards. `armFor` counts too: its statements go the same way, and `packages/server/test/sites/plans-hang.test.ts` holds with an open test.
- **Q45.1503 The token.** The link carries `visitorToken(id)`, only with consent. The link is made by `signupAddress` (`sites/addresses.ts`) from `card.link` of the loader (`PlansCurrent`, `packages/site/src/parts/plans/current.ts`: plan, offer, seats); signup reads it with `askedOf` (`apps/client/src/views/signup/asked.ts`). Not to be confused with `visitorToken` of `sites/consent/visitors.ts`, TWS3's cookie. The code of an offer wins over a test (part 43, D15). The token is signed with a key of its own, `VISITOR_TOKEN_KEY`, in the projects `client` and `site` (`sites/secrets.json` allows it already); TAB5 is asked to read that key and not one derived from the sign-in's secret. Without the key: no token, and the version in use is shown and charged.
- **KWS26 in full.** `tools/kpi/sites/kws26.mjs` gets visits with open tests, with and without consent, a token of another visitor and an expired token. Target as before: 0 differences of 1,000, 0 prices shown that could not be read.
- **Q45.1506 The steps after the website: `recordSiteStep`** (TWS3 left this to TWS15 by name; NOT IN YET: until it is built, signup, first use, payment, renewal and cancelling are not tracked). `recordSiteStep(tx, step)` of `packages/server/src/sites/visits/steps.ts` is the one way to write `tenant.site_steps`; the rows lie in tenant one.
  - One job in tenant one for each signup of a company, whether it came by the website or not, some minutes after the signup, since page views become a visit up to a minute later. `siteId` and `visitorId` come from the token TAB5 reads at `signup.start` when there is one, else null. Who the visitor is says `visitorOf(request, site)`, never a field of a request.
  - One job on the platform's own events that records `first_use`, `payment`, `renewal` and `cancelled`, with the id of the event as `sourceId` and the new company as `subjectId`.
  - On `signup_missing` the job comes again; it never ends as done. Never inside the signup or the payment itself. A job may be killed at any point and may run twice: one row each.
  - TWS3's words: `autobuild/archive/TWS3/reports/TWS3S19.md`, "For the chain session:"; TWS13 shows the figures.

## Independent review (prices, so Fable, high)

A token of another visitor, one used twice, a price after its test ended, consent taken back between page and signup.
