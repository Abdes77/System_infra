# TADLS06 · Structure and `findByMarker`

## Outcome

The wire reads what stands in an account: campaign groups, LinkedIn campaigns and creatives, page by page,
and finds our own objects again by the marker in their name. The server uses this after a lost answer to
decide whether something was created, and to see everything that could spend. So a doubt is read as "active"
and an unreadable amount as null, never the other way round.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1012 and Q41.1013 (lines 194 to 217)
- docs/research/advertising-wire-linkedin.md: `listObjects`, `getObject`, `findByMarker`
- packages/ads-wire-linkedin/src: the helpers, `accounts.ts` (the pattern); the fixtures of the three operations

## Owns

- packages/ads-wire-linkedin/src/objects.ts; additions to `adapter.ts`, `notes.ts`, `ids.ts`
- packages/ads-wire-linkedin/test/objects.test.ts; more cases in the three fixture folders

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.
- A fixture of TADLS03 changes only with a line under `Fixtures changed:` that quotes the vendor's page.

## Interfaces

- `campaign`: `GET /rest/adAccounts/{a}/adCampaignGroups?q=search`. `ad_group`:
  `GET /rest/adAccounts/{a}/adCampaigns?q=search`, by campaign group when `parentId` is given. `ad`:
  `GET /rest/adAccounts/{a}/creatives?q=criteria` with `X-RestLi-Method: FINDER`, by LinkedIn campaign when
  given. 100 a page, cursor `pageToken`. A `parentId` for `campaign` is not used in the request. The request
  names every status of its kind except `REMOVED`, so nothing that could spend is hidden: `ACTIVE`, `PAUSED`, `ARCHIVED`,
  `CANCELED`, `DRAFT`, `PENDING_DELETION`, for LinkedIn campaigns also `COMPLETED`; in `search=(…status:(values:List(…)))`
  for the first two, in `intendedStatuses=List(…)` for creatives. Kind `keyword` throws a
  `TypeError` in all three operations.
- `getObject`: by id; a creative by its encoded URN with `fields` that include `metadata`; 404 is `ok` with null.
- Status: `PAUSED`, `DRAFT`, `ARCHIVED` are `paused`; `CANCELED`, `CANCELLED` (LinkedIn's second
  spelling for campaign groups; the spec does not name it, question 20), `REMOVED`, `PENDING_DELETION` are `removed`;
  `ACTIVE`, `COMPLETED` and every unknown word are `active`. For a creative the word is `intendedStatus`.
- Review of an ad: `PENDING`, `NEEDS_REVIEW` are `pending`; `APPROVED` is `approved`; `REJECTED` is `rejected` with
  its `rejectionReasons`; else `unknown`. Campaign groups and LinkedIn campaigns: `unknown`, their
  `servingStatuses` without `RUNNABLE` in `reviewReasons`. A draft creative has no `review`: `unknown`.
- `dailyMinor` from `dailyBudget`, `lifetimeMinor` from `totalBudget`, with `minorExact`; null when the amount
  does not fit the currency's digits or the currency is not `ctx.currency`.
- `endDay`: the UTC day of `runSchedule.end` less one millisecond, or null. `sharedBudgetId` null. `parentId`
  from the object's campaign group or LinkedIn campaign. `finalUrl` from `metadata.landingPage` in `getObject`,
  null in lists. A missing `name` is `''`; a missing id makes the answer class `unknown`.
- `findByMarker`: the request of `listObjects` with `sortOrder=DESCENDING`: all three finders sort by id, newest first
  (question 5). LinkedIn's search by name is not used. Keeps objects
  whose name ends with ` [<marker>]`, or whose landing address holds the marker when the answer has one.
  `nextCursor` is passed on also when nothing matched. An empty marker throws.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listObjects getObject findByMarker` and
  `notes listObjects getObject findByMarker` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts objects.test.ts` passes; a table test holds
  every status and review word, an unknown word, a budget in another currency, one with too many decimals
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS06` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Creating and changing (TADLS07 to TADLS09); setting a group's total budget (TADL2, `src/group-budget.ts`).
