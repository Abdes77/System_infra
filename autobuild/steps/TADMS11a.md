# TADMS11a · The customer's data and the trade check

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1215, Q41.1216. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1215 Q41.1216`.
- Beside: one at a time of TADMS02b, TADMS01a, TADMS15a, TADMS18a, TADMS13a, TADMS18b, TADMS20a, TADMS05, TADMS20b, TADMS12a,
  TADMS13b. Beside a database step (TADMS03, TADMS04, TADMS05): no full run while that one is open (contract section 3).

## Outcome

What a platform must be told about the customer is put together once from what the tenant already told us, it is known what is still
missing, and a trade that platforms examine closely waits for a person.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1215, Q41.1216
- `packages/records/src/store/entities.ts` lines 1 to 120 (`defaultEntity` of `@erp/records/entities`)
- `packages/server/src/billing/{store,stripe}.ts`: `customerOfTenant`, `stripeClient`; `packages/server/test/billing/support.ts`
  (the Stripe stand-in in tests)
- `packages/server/src/knowledge/sources.ts` (`listSources`); `domain_list` in `packages/db/src/platform-api.ts`
- `packages/server/src/advertising/managed/{trades,settings}.ts` (TADMS06a), `packages/db/migrations/tenant/4120_ads_managed.sql`

## Owns

- `packages/server/src/advertising/managed/{details,trade-check}.ts`
- `packages/server/test/advertising/managed/{details,trade-check}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `readDetails(db, deps?)` → per member value and `source` (`tenant`, `staff`, `entity`, `stripe`, `knowledge`) in the order of
  Q41.1215. Stripe is asked once and only when something is missing; its answer is never stored; `deps.stripe` as in
  `billing/checkout.ts`; a failing Stripe means "not known", never an error of the caller.
- `missingFor(details, platform)`: complete means what Q41.1215 lists; region and postal code for US and CA only; `http` only for
  TikTok; a zone `Intl` knows, of the form `Region/City`; `UTC` of a legal entity counts as not known.
- `saveDetails(db, actor, { values, source: 'tenant' | 'staff', now })` through `commitChange`, with `version`; audit and event
  `advertising.details.changed` hold the **names** of the changed members, no value. A member set to null falls back to the next
  source.
- `advertiserDetails(db)` for later tracks: website, country, address, zone and trade with their sources.
- `sentAdvertiser(details, platform, ourAddress)`: what goes to the platform; at Microsoft `ourAddress` with `ours: true`, without
  it null (the task `our_address` is TADMS13c's).
- `trade-check.ts`: `tradeState({ trade, tradeAllowed, heldTrades, tiktokTrades, platform })` → `ok`, `trade_check`, `trade_value`;
  `allowTrade(tx, { trade, now })` stores `trade_allowed` for exactly that trade. Another trade is checked again.
- The check `no-crm-code` refuses the words `company` and `contact` in `packages/*/src`: name members as the table does.

## Done when

- `details.test.ts`: each source alone and each pair in its order; each missing member; the zone cases; Stripe asked zero times when
  nothing is missing and once otherwise; tenant B reads nothing of A
- no value of a member in audit, event or log (marked values searched in all three)
- `trade-check.test.ts`: every held trade, `other`, allowed and then changed, TikTok without a number
- `attacks --step TADMS11a` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/details.test.ts
  packages/server/test/advertising/managed/trade-check.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS11a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS11a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS11a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The two procedures, the tasks `advertiser_data` and `details_changed` (TADMS11b).

## Review

By an agent that did not see the work, on Opus at high effort. Look for a value that reaches a log, an audit row or an event, for a
zone or country that is guessed, and for a trade that gets past the check by a change of spelling or of order. A reviewer does not
run the full `pnpm verify` (contract section 1).
