STATUS: DONE

Built in lane 8 (contract section 3): no `save` and no line with the full run; the orchestrator makes it when joining. Work is uncommitted.

Done when:
- `details.test.ts` (41 tests after the review), all green. Each source alone, saved before entity before Stripe for each member, entity and Stripe
  together, website saved / custom domain / crawl address; each missing member per platform and country; 5 good and 15 bad zones, every
  zone `Intl` lists, and four zones of a legal entity; Stripe asked 1 or 0 times for each member in US, CA and DE; tenant B reads
  nothing of A (M1-12).
- No value of a member in audit, event or log: case M7-3 searches all of the tenant's audit and outbox rows and every console line for
  the marked values, with a failing Stripe whose message is marked. The test "that fails" also marks Stripe's `code` and `param`.
- `trade-check.test.ts` (12 tests), all green: every held trade on every platform, against every other allowed trade; `other`; allowed and
  then changed (and an answer for the old trade that comes late); TikTok without a number; M6-9, M6-10.
- `node autobuild/steps/tadm-checks.mjs free`: `free: 26 files read`, ok. `contract`: ok.
- `node autobuild/steps/tadm-checks.mjs tests <both files>`: ok; `Test Files 2 passed (2)`, `Tests 53 passed (53)` after the review.
- `node autobuild/steps/tadm-checks.mjs attacks --step TADMS11a`: `asked for 4`, ok.
- `node autobuild/steps/tadm-checks.mjs scope TADMS11a`: ok.
- `autobuild/steps/phases.sh`: typecheck exit 0, lint exit 0, check exit 0.
- Beyond the brief, the suites that read the source tree (auth census, workflows, adapters, ai, email union, db seams and exports) and
  all of `packages/server/test/advertising`: 35 files, 757 tests passed.

Rule 14: no new package, nothing copied. Only installed pieces were looked for and used: `isSupportedCountry` of `libphonenumber-js` (list of real countries), `isTimeZone` of `@erp/money`, `Intl`, the `stripe` SDK with `stripeClient` and `customerOfTenant` of billing, `defaultEntity`, `listSources`, `domain_list`, and the Stripe stand-in of `tools/stripe-mock` in tests.

Provides: `packages/server/src/advertising/managed/details.ts` and `trade-check.ts`
- `DETAIL_MEMBERS` (the ten columns in the table's order), types `DetailMember`, `DetailSource`, `Detail`, `Details` =
  `{ members: Record<DetailMember, { value, source }>, version, tradeAllowed }` (version 0: nothing saved), `DetailsDeps`
  (`stripe`, `platform`, `db` of `BillingDeps`), `DETAILS_CHANGED` = `'advertising.details.changed'`
- `readDetails(db, deps?): Promise<Details>`; opens its own short transactions and may send a request, so never inside a transaction
- `advertiserDetails(db, deps?)`: the members without `legal_name` and `phone`
- `missingFor(details, platform): DetailMember[]`
- `sentAdvertiser(details, platform, ourAddress): SentAdvertiser | null` = `{ legalName, websiteUrl, trade, phone, street, city, region,
  postalCode, country, ours?: true }`; throws a `TypeError` with member names when `missingFor` names any. `trade` is OUR key: whoever
  calls `createAccount` puts the platform's value in its place (`tiktokTradeOf`, `tradeOf(key).microsoft`)
- `saveDetails(db, actor, { values, source, now }): Promise<{ version, changed: DetailMember[] }>`; `ValidationError` with
  `{ path: <member>, code: 'invalid' }` for each refused member. It does not check who may do it.
- `tradeState({ trade, tradeAllowed, heldTrades, tiktokTrades, platform }): 'ok' | 'trade_check' | 'trade_value'`
- `allowTrade(tx, { trade, now }): Promise<void>`, inside the caller's `commitChange`, which writes the audit row

Deviations:
- "Stripe is asked once otherwise": it is asked only when something Stripe can have is missing (name and address). When only the
  trade, the zone or the website is missing it is not asked, because it has none of them.
- `allowTrade` takes `now` as settled and does not read it: table 4120 has no column for the instant.
- Size: 1,291 lines instead of 770, 860 of them tests. No clean cut: both files are read by the same attack cases.
- The order is per member, as Q41.1215 says, but an address is one place (changed by the review): a source whose address differs from
  what is known already adds no part of it, and the rest is missing.
- A Stripe that does not answer looks like missing data, as the brief asks. So a short failure can raise the task `advertiser_data`
  (TADMS11b); the next read ends it.

Also changed: packages/server/src/advertising/managed/settings.ts and packages/server/test/advertising/managed/settings.test.ts (by the review: `ourAddress` refuses what Microsoft's wire refuses)

Skipped: none. No live check belongs to this step.

Lines for docs/DECISIONS.md:
- TADMS11a: Stripe is asked only when a member it can have (name, address) is missing for that country; one request, no second try, 5 s at most, so that a job of 20 s is not held up.
- TADMS11a: only a custom domain that is `active` counts as the website: a pending one is not proven to be the tenant's and may not work. Its source reads `knowledge`: the list of sources has none for domains, and `tenant` would say that they saved it.
- TADMS11a: a zone needs one of the ten areas of the IANA list before the city, so `Etc/UTC` and old names such as `US/Pacific` count as not known, like `UTC`. No zone is translated into another.
- TADMS11a: a country is one that `libphonenumber-js` lists, exactly as written: `UK`, `EU` and `de` are refused, not corrected.
- TADMS11a: a value of a source that cannot be used (too long, unknown country, no city in the zone) is not known, and the next source counts. A saved value that has become unusable, such as a trade taken out of trades.json, is missing and is asked again; `allowTrade` refuses such a trade.
- TADMS11a: saving the value that is saved already writes nothing: no version, no audit row, no event. The first save is version 1; `allowTrade` raises the version too.
- TADMS11a: at Microsoft the country of the sent advertiser is that of our address, because the address is ours as a whole.

Lines for autobuild/FINDINGS.md: none

Verify: exit 0 in 1574 s (1574 test files, 60130 tests)
