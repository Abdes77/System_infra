# TADLS09 · Status, budget, bid, end day

## Outcome

The wire changes what runs: pause, resume, remove, a new daily budget, another bid, another last day. A
change that may have been applied is never reported as "not applied". With this step every operation the
contract requires exists, so `wire` gets its real type.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1021 (lines 296 to 309), Q41.1017's table of bids (242 to 265), "Decisions taken by
  default" 3, 4 and 7 (437 to 467)
- docs/research/advertising-wire-linkedin.md: `setStatus`, `setBudget`, `setBid`, `setEndDay`, `## Settled questions`
- packages/ads-wire-linkedin/src: the helpers, `bids.ts`, `create.ts`, `adapter.ts`

## Owns

- packages/ads-wire-linkedin/src/changes.ts; `adapter.ts` (the final type); additions to `notes.ts`
- packages/ads-wire-linkedin/test/fixtures/{setStatus,setBudget,setBid,setEndDay}/, test/changes.test.ts

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.

## Interfaces

Fixtures first for the four operations (not in TADLS03, by the spec's line limit).

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

This step is money or secret safety. Its review is by an agent that did not see the work, on `opus` at
`high` where a Fable review would stand (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").
Your report has the line `Fable owed: TADLS09: second look at setStatus, setBudget, setBid and setEndDay (money: a change that is lost or misread)`; the track session copies it to
`autobuild/FABLE_OWED.md`.

- All are `POST` with `X-RestLi-Method: PARTIAL_UPDATE` and `{"patch":{"$set":{…}}}` to the object under
  `/rest/adAccounts/{a}/` (`adCampaignGroups/{id}`, `adCampaigns/{id}`, `creatives/{encoded URN}`). Only 204 is
  `ok`, with the input's id (a batch: see `setEndDay`). 408 and 5xx have `outcome: 'unknown'` (question 22).
- `setStatus`: `active` is `ACTIVE`, `paused` `PAUSED`, `removed` `PENDING_DELETION`; for an ad the field is
  `intendedStatus`. Kind `keyword` throws. The input does not say whether the object is a draft, so the words never
  change; `WIRE_NOTES.setStatus` names the cases LinkedIn refuses, with nothing changed:
  - `removed` on a draft, or on an ad in a draft LinkedIn campaign: LinkedIn's pages want `DELETE` there, which the
    wire cannot choose (the spec's decision 3); `PENDING_DELETION` is likely a 400, not confirmed. An error stays an
    error; the draft that is left spends nothing.
  - `paused` or `active` on an ad group inside a draft campaign: 400 (question 17). It does not run there. The order
    to start is the campaign, then its ad groups, then the ads.
  - `paused` on an ad that LinkedIn still reviews: 400. Its ad group can be paused instead.
- `setBudget`: `dailyBudget` of an ad group. Kind `campaign`, or an amount of zero or less, throws.
- `setBid`: `optimizationTargetType`, `costType`, `unitCost` together from `src/bids.ts`; the input has no goal, so
  `max_clicks` takes the column "other goals", `max_conversions` and `target_cost` the column `leads`. A limit or
  target that does not belong to the strategy throws, as in TADLS07b. Kind `campaign` throws. `WIRE_NOTES.setBid` says
  that the goal is guessed and that a wrong guess is a 400 with nothing changed; it has `confirmed: false`, because no
  page shows a patch of `costType`.
- `setEndDay`: on the ad groups; the end is 00:00 UTC of the day after `endDay`; an end not after `ctx.now` throws.
  The patch is nested, `{"patch":{"runSchedule":{"$set":{"end":…}}}}`, because `start` may not change and the input
  has none. One id is a `PARTIAL_UPDATE`; several are one `BATCH_PARTIAL_UPDATE` to `adCampaigns?ids=List(…)` with one
  entity per id. No id, or the same id twice, throws. The answer's id is `campaignId`. A batch answers **200** with
  `results` (`{ "<id>": { "status": 204 } }`) and `errors` (`{}`, missing, or the full error form per id); its keys
  are bare numbers. Every id must be there with a success status: one failed or missing id makes the whole answer an
  error with `outcome: 'unknown'`, the class and code of the first failure, and `field` the ad group's id. A 204 to a
  batch names no id, so it is class `unknown`, not `ok` (question 7; a fixture with `confirmed: false`).
  `WIRE_NOTES.setEndDay` has `confirmed: false`: the nested form is shown on this endpoint for another member, not for
  `runSchedule` (question 8). It also says that no page shows a new end alone starting a `COMPLETED` one again.
- `src/adapter.ts`: `export const wire: AdsWire`; the type `Unfinished` goes.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures setStatus setBudget setBid setEndDay` and
  `notes setStatus setBudget setBid setEndDay` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts changes.test.ts surface.test.ts` passes; a test
  holds that no answer but 204 (or a complete batch answer) is `ok`, and that a 408, a 5xx or a cut body has
  `outcome: 'unknown'`
- `grep -q 'wire: AdsWire' packages/ads-wire-linkedin/src/adapter.ts`
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; the report has `Fixtures first:` and `Fable owed:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS09` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- A campaign group's budget (TADL2); replacing an ad group when the bid's goal is unknown (TADL2).
