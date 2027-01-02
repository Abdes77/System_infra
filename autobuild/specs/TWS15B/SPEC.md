# Spec of track TWS15B: the owner's own site with tests of prices

Follow-up of TWS15, whose early part shows plans and offers without tests. Needs TWS6 (tests of sites) and TAB5 (tests of prices) in `main`. Branch `claude/final-build-tws15b`. No migration expected. Feature key: `sites.plans`, which exists.

Read: `autobuild/archive/TWS15/SPEC.md` (what is built and decided), `autobuild/specs/TWS15/SPEC.md` if it is still there, `docs/design/part-45.md` section 9, `docs/design/part-43.md` 10.4 and D15.

## Requirements

- **Q45.1502 The version.** With consent, `armFor({ kind, subject, unit: 'visitor:<id>', act })` for each plan, price and offer shown; without consent the version in use, not counted. The place for it is the loader `plans.current` (`packages/server/src/sites/plans.ts`), which today asks the shared rules of `packages/server/src/plan-terms/`. The rule stays one: `signup.terms` has to choose by the same call.
- **Q45.1503 The token.** The link carries `visitorToken(id)`, only with consent. The code of an offer wins over a test (part 43, D15). The token is signed with a key of its own, `VISITOR_TOKEN_KEY`, in the projects `client` and `site` (`sites/secrets.json` allows it already); TAB5 is asked to read that key and not one derived from the sign-in's secret. Without the key: no token, and the version in use is shown and charged.
- **KWS26 in full.** `tools/kpi/sites/kws26.mjs` gets visits with open tests, with and without consent, a token of another visitor and an expired token. Target as before: 0 differences of 1,000, 0 prices shown that could not be read.
- **Signup steps of a visit.** TWS3's `recordSiteStep` for signup, first use, payment, renewal and cancelling (board order 1294), by a job that runs some minutes after the signup, since page views become a visit up to a minute later (order 1518).

## Independent review (prices, so Fable, high)

A token of another visitor, one used twice, a price after its test ended, consent taken back between page and signup.
