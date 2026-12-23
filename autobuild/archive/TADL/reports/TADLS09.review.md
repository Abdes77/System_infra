# TADLS09 · Status, budget, bid, end day: review

Two small problems found and repaired. The four requests agree with LinkedIn's pages as far as those show them, and no answer was found that says "not applied" of a change LinkedIn may have made.

Changed after the full run:

- `packages/ads-wire-linkedin/src/changes.ts` (one condition in `readBatch`)
- `packages/ads-wire-linkedin/src/notes.ts` (one sentence in `setEndDay`)
- `packages/ads-wire-linkedin/test/changes.test.ts` (two rows, one test, one row for the note)

The full `pnpm verify` was not run again (contract, section 1). No fixture changed. No frozen contract file changed in the step, and no file was copied from elsewhere.

Fable owed: TADLS09: second look at setStatus, setBudget, setBid and setEndDay (money: a change that is lost or misread)

Pages opened: (22 December 2026, all with `?view=li-lms-2026-11`)

- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11

The page of bid combinations (`ads-reporting/ad-budget-pricing-type-combinations`) was read from the copy an earlier step of this track saved, not opened again.

## Found and repaired

1. **Low: a batch answer with a result for an ad group nobody asked for was `ok`.** `docs/DECISIONS.md` (TADLS09) says such an entry is class `unknown`, but the code looked only at
   strange ids under `errors`. An answer with 204 for both ad groups and a third id under `results`, even one with a 400, was `ok`. It is class `unknown` with `outcome: 'unknown'` now. The
   two new rows fail against the old code and pass with the new.
2. **Low: the greatest number of ad groups was only in the step report.** `setEndDay` throws for about 400 ad groups or more (ids of nine digits), because the address would be too long.
   A caller reads `WIRE_NOTES`, so the note now says it, and that they can be sent in parts. A test holds that 390 fit and 400 throw.

## What was checked

- **Fixtures against the pages.** Address, method, field names, enum words and 204 agree for the single updates: `status` for campaign groups and LinkedIn campaigns, `intendedStatus` for creatives,
  `PENDING_DELETION` for what is not a draft, `dailyBudget` as in the page's sample. The batch body (`results` with `status` 204, `errors` with the full error form) is that of examples 2 and 3 of the
  page of errors. What no page shows is `confirmed: false`: `costType` in a patch, the nested `runSchedule`, the 200 of the batch, the body for an ad in review.
- **Fixtures first.** The sums in the step report match the files.
- **The guessed goal of `setBid`.** By the page of combinations, `MAX_CLICK` is not allowed for `LEAD_GENERATION`, nor `MAX_LEAD` for `WEBSITE_VISIT`, and `CAP_COST_AND_MAXIMIZE_LEADS` is not listed for
  `WEBSITE_VISIT`. So a wrong guess is a combination LinkedIn does not list, not another valid bid. `NONE` with `CPC` is allowed for both, so a click limit needs no guess. The three fields always go together.
- **Outcomes.** Single: only 204 is `ok`; 408, 5xx, other statuses and a cut body are `unknown`. Batch: one failed or missing id is `unknown` whatever the HTTP status is. A 4xx that names no ad group is
  `not_applied`: reasonable, but it rests on LinkedIn refusing the request as a whole.
- **`setEndDay`.** The end is midnight UTC after the last day, an end at or before `ctx.now` throws, `start` is never sent, and the answer's id is the campaign's.
- **`accountOf`** reads the right account from the single and the batch request.
- **Earlier files.** `objectPath` gives `getObject` the same address as before; `runSchedule` is only exported; the two changed test files changed an import and no assertion. `wire` has the type `AdsWire`.
- **Not changed, for later steps:** the page says a `COMPLETED` LinkedIn campaign is started again with `status`, `end` and the original `start` together, and lists `DATE_IMMUTABLE_WHEN_PASSED` for an end that has
  passed. So `setEndDay` should not be relied on to restart one; the note says that no page shows it.

## Commands run after the changes

- `tadl-checks.mjs fixtures` and `notes` for the four operations, `scope`, `contract`: each ok
- `tadl-checks.mjs tests conformance.test.ts changes.test.ts surface.test.ts`: `1068 tests passed`, `tadl tests ok`
- `grep -q 'wire: AdsWire' packages/ads-wire-linkedin/src/adapter.ts`: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
