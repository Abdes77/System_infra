# TADSS25b · The report, and the shapes of the procedures

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1185, Q41.1186, Q41.1187. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1185 Q41.1186
  Q41.1187`

## Outcome

One function answers what advertising cost and brought, for tenant and staff alike, and every view of it adds up to what the
platforms charged. The inputs and answers of all tenant and staff procedures exist as zod schemas; no procedure is mounted, because
the feature keys are not in `main` yet.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md: A21 (`grep -n "A21" docs/design/part-41.md`)
- autobuild/SPEC.md: the two tables of Q41.1185 and Q41.1187; docs/design/part-41.md lines 717 to 770
- packages/api-contract/src/schemas/{schedule,money,index}.ts (the pattern)
- packages/server/src/advertising/limits/{money,months,funds}.ts, sync/figures-store.ts, funds-port.ts
- packages/money/src/convert.ts (`roundHalfAway`)

## Owns

- packages/server/src/advertising/report/{report,math,outcomes,figures}.ts
- packages/server/test/advertising/report/{report,math}.test.ts
- packages/api-contract/src/schemas/advertising.ts, one line in schemas/index.ts,
  packages/api-contract/test/advertising-schemas.test.ts
- packages/api-contract-admin/src/advertising/schemas.ts, packages/api-contract-admin/test/advertising-schemas.test.ts

## Do not change

- Both `contract.ts` files and `contract/index.ts`: a procedure without a handler or feature key fails the checks.
  `packages/api-contract-admin/src/index.ts` (TADH edits it; TADSS26a adds the export).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **Settled: not split, up to about 1,700 lines with tests is accepted.**
- In the answer of `status` the `platform` of a need is nullable (part 39 has one without a platform); everything else of the table
  as it stands.
- **Shapes.** Inputs are `z.strictObject`; amounts safe integers >= 0 (a budget > 0); currency three capitals; real days, `from <=
  to`, at most 400; ids uuids; external ids 1 to 200 characters without control characters; reasons 1 to 500. Names
  `advertisingPlatformSchema`, `advertisingReportRowSchema` with `AdvertisingReportRow` (Q41.1186, costs nullable, **and a member
  `platform` in every view**, by platform, day and ad: asked by the chain session so that TADV need not add it; the
  `other:<platform>` rows have it too; a DECISIONS line; the `key` of a row of `by: 'ad'` is our id of the ad in `ads_objects`, or
  `other:<platform>`), `advertising<Procedure>InputSchema` and `…OutputSchema`, error codes as `z.enum` lists. What the table shows
  as `| null` is nullable, nothing else is. No answer has a member for a platform's message; `error_message` of a change is in the
  staff answer only. A plan in a staff input is `z.unknown()` of at most 256 KiB: the kernel judges it.
- `adsReport(db, { from, to, by })` → `{ rows, figuresThrough, leadsFrom }`; `figuresOf(db, { accountIds?, level, from, to })` for
  later tracks, each row with its `readAt`; `registerOutcomeFigures(provider, { gives }?)` with `gives` a list of `leads` and
  `customers`, default both, and `provider(db, { from, to }): Promise<OutcomeFigure[]>` and `OutcomeFigure { platform, day,
  campaignId, adGroupId, adId, leads, customers }`, our ids or null where the origin is not known, day in the account's zone;
  `outcomesOf(db, { from, to })` reads it for the report and for later rules. **Several providers are added up** (TADI gives leads,
  TADC customers): rows of the same platform, day, campaign, ad group and ad are summed; the same function registered twice counts
  once. **One that throws fails the report** (`OUTCOMES_UNREADABLE`): a part of a sum never looks like the whole. A row with a
  foreign id is left out. `leadsFrom` is `crm` exactly when a provider that gives `leads` is registered, else the platform's leads
  are shown.
- `by: 'platform'` and `'day'` use level `campaign`; where the account's own figure of a day is higher (TikTok: campaigns nobody can
  list), the difference counts under the platform and day. `by: 'ad'` uses level `ad`; per account and day what the ads do not
  explain goes into one row `other:<platform>`; when the ads of a day add up to more than its campaigns (read at different moments),
  that day's ads are left out and the whole day goes to `other`. So every view has the same total, and no row is negative.
- `figuresThrough` is the earliest over the accounts in the report, null without a reading; days after it are shown as they are and
  never guessed.
- `feeMinor`: `summary().feeBp` of the port on managed accounts, `roundHalfAway(spend × bp, 10,000)` per row; no port: 0. The sum of
  the rows' fees may differ from the fee of the sum: the test names the rule used and the report shows rows.
- Currencies are never added; a converted total exists only with rates of `ads_months`. Platform leads are rounded for display (half
  away), the row keeps its fraction. Costs are null when the divisor is 0.
- Labels: the platform's key, the day, the ad's first headline or name from `ads_objects.data`; at most 200 characters; never a
  platform's message.

## Done when

- two providers: the same key summed, one registered twice counted once, one that gives only `customers` leaves the platform's leads
  standing, one that throws fails the report; `figuresOf` gives `readAt`
- `math.test.ts`: tables of amounts, zero divisors, JPY and KWD, a negative or unsafe input refused
- `report.test.ts`: 3 accounts, 2 currencies, 60 days generated (seeded): every view adds up to the campaign or account figures to
  the last minor unit; a connected account has no fee; with and without a provider, a port and rates; 400 days; tenant B gets
  nothing
- every row of each of the three views names its platform, and grouping a view by it gives the platform view's spending
- `advertising-schemas.test.ts` in both packages: per schema a table of accepted and refused values, an unknown member refused;
  `pnpm check` finds no new procedure
- `free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/report/report.test.ts
  packages/server/test/advertising/report/math.test.ts packages/api-contract/test/advertising-schemas.test.ts
  packages/api-contract-admin/test/advertising-schemas.test.ts` passes, and so do the other commands of the plan for this step:
  `pnpm test packages/api-contract packages/api-contract-admin`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS25b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS25b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Contract modules, handlers, permissions (TADSS25c, 26a, 26b); the procedure `results` (TADSS25c); the monthly notification
  (TADSS27).

## Review

By an agent that did not see the work, on Opus at high effort. Add up by hand one case per view from the rows in the database;
compare each member of the schemas with the two tables. A reviewer does not run the full `pnpm verify` (contract section 1).
