# TADLS07b · Bids, create campaign and create ad group: review

One problem found and repaired. The two requests, the bids and the schedule are right as built.

Changed after the full run:

- `packages/ads-wire-linkedin/src/notes.ts` (text of one note)
- `packages/ads-wire-linkedin/test/create.test.ts` (two assertions added)
- `docs/research/advertising-wire-linkedin.md` (one line corrected)

The full `pnpm verify` was not run again (contract, section 1). No frozen contract file changed in the step, and no file was copied from elsewhere.

Pages opened (22 December 2026, all with `?view=li-lms-2026-11`):

- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/campaign-objectives?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11

## Found and repaired

1. **Medium (money, in words only): a spending limit that LinkedIn does not promise us.** `WIRE_NOTES.createAdGroup` said that a whole run costs "not more than its
   days times the budget", and the research document said the same. On LinkedIn's page that sentence stands under "Lifetime Pacing", and "To enable Lifetime
   Pacing, set the `pacingStrategy` to `LIFETIME`". Our request does not send that field; the page then says "paced based on the forecast for the day". A later step
   could have built its spending limit on the sentence. Both texts now say that the total is not promised to us, and a test ties the note to the request having no
   `pacingStrategy`. The request itself is unchanged: neither the brief nor the spec names the field.

## What was checked

- `createCampaign` against the page: address, `account`, `name`, `runSchedule.start` (required), `status` `DRAFT` (one of the two allowed), an end only with a total
  budget. The page names neither the status nor the id header of the answer, so `confirmed: false` is right.
- `createAdGroup` against the page, field by field: every required field is sent; the end is exclusive; budget days are in UTC; `STANDARD_UPDATE` is allowed for both
  objectives; 201 with `x-restli-id`. The words of `status`, `politicalIntent` and `costType` are the page's. `WEBSITE_VISIT` is the word of the combinations page.
- The bids against the combinations page: all rows but `CAP_COST_AND_MAXIMIZE_LEADS` are listed for their objective; that one is absent there for
  `LEAD_GENERATION`, as the note says. The cost types are those of the campaigns page.
- Wrong inputs, `undefined` included: a missing budget, target, limit, page or day ends in a `TypeError`; no limit is dropped silently.
- Tests: eight faults of my own, one at a time (bid column fixed to leads, offsite delivery on, 200 read as success, a default budget, `calls` without an objective,
  locale of the last language, wrong cost type for the lead target, automatic bidding with a price) each made tests fail. All were taken back.
- The two lines in `docs/DECISIONS.md` are fair readings of the brief. The harness, `wire.ts` and the fixtures are unchanged.
- `TADLS07b.verify.json` agrees with the builder's `Verify:` line (exit 0, 1570 s, 51205 tests). I did not check the cause given in `TADL-F1` (`oauth.test.ts`).

Run after the change: `tadl-checks.mjs` `fixtures`, `notes`, `scope`, `contract` ok; `tests` ok (721, the whole package); `tools/verify.mjs --only typecheck`,
`--only lint`, `--only check` each exit 0.

## For later steps (no fault of this step)

- TADL2, TADK: do not take days times daily budget as the most a run can cost. Whether to send `pacingStrategy: 'LIFETIME'` is a decision for the spec and its fixtures.
- A start of today is `ctx.now`, which LinkedIn may refuse as `DATE_TOO_EARLY`; the live check must try it (the builder's report says so too).
- Still owed: `Fable owed: TADLS07b: second look at createCampaign, createAdGroup and the bids (money: budget, end, bid)`.
