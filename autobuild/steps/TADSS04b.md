# TADSS04b · Tables for the platforms' fees and for the country of a place

- Mark: needs nothing but `main` and the free half. The number 4116 is free: `advertising.manage` came with `main` (3901, TLFC).
- Requirements: Q41.1115, Q41.1116. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1115 Q41.1116`

## Outcome

There is a place for what a platform's fee cost us per day and country, and for the country a platform itself gives to a place it found.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/db/migrations/tenant/{4113_ads_objects,4114_ads_figures}.sql; docs/HOWTO.md: "Add a table" for tenants
- the shared lists of contract section 5; packages/server/src/advertising/core/keep.ts; packages/server/test/advertising/{locks,linear}.test.ts

## Owns

- packages/db/migrations/tenant/4116_ads_platform_fees.sql; the shared lists (added lines); packages/db/test/tenant-rows.ts (a factory)
- packages/server/src/advertising/core/keep.ts (one table more), core/owned.ts (`noteAsset` takes `country`), their tests
- packages/db/test/ads-platform-fees.test.ts
- packages/server-admin/src/lifecycle/export-columns.ts and packages/server/test/export/export-secrets.test.ts: the lines below

## Do not change

- 4110 to 4114.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `tenant.ads_platform_fee_days`: `tenant_id, account_id, day, country, spend_minor, known, rate_ppm, fee_minor, currency, read_at`, `created_at`,
  `updated_at`; key `(tenant_id, account_id, day, country)`; `country` is `^[A-Z]{2}$` or `unassigned`; amounts from 0; `rate_ppm` 0 to 1,000,000; no default for an amount
  or a rate. `tenant_fn.protect`. `erp_client` may delete (a day is written anew as a whole, and cleaning); `erp_admin` may not.
- `tenant.ads_assets.country text` with `^[A-Z]{2}$`: the platform's own word for a place, null when it says none. `ads_reads.kind` also takes `country`.
  Additive: a new column, a wider check (add `not valid`, validate, drop the old).
- **For the cap and the money** (contract sections 12 and 14), new columns without a default: `ads_accounts.cap_reading jsonb`, an object of at most 2 KiB: the last complete reading of the platform's counter (`counterId`, `counterMinor`, `counterAt`, `limitMinor` or null, `baseMinor`, which may be below 0, `sign` (true from a sign of a counter that began anew until the base is made again), and `seenId`, `seenMinor` of the last reading while the platform was not confirmed); only `limits/cap.ts` reads and makes its inside (TADSS13b, 22b). The limit a cap set, the one it replaced and `since` stand on the change's own row (`noted`, `guard`), so no other column is needed. The older `cap_minor` stays unused; `ads_settings.port_owed jsonb`, an object of at most 2 KiB with `what` `lower` or `stop`.
- `clearOld` clears fee days after 25 months like figures; the order of locks gets the table after `ads_figures`, under the account's lock.
- `noteAsset` keeps its signature with one optional member `country?: string | null`. **For the kind `place` the label is the platform's own answer, word for word** (contract section 15): today `shortLabel` cuts every label to 500 characters and drops what cannot be stored; for a place
  that is refused instead (`place_unclear`), because a binding reads the country out of it. For the other kinds it stays.

**Replan of 29 December 2026, after the merge of `main`** (it wins over the lines above):

- **What the customer gets in an export** (contract section 5). `ads_platform_fee_days` gets a line in `TENANT_COLUMNS`; `rate_ppm` and `fee_minor` are left out (reason: what a platform's fee cost us), every other column is named. `ads_assets.country` is named. `ads_accounts.cap_reading` and
  `ads_settings.port_owed` are marks of our app, as `ads_reads.cursor` is: left out. Each of the four columns left out is added to the second list of `export-secrets.test.ts`. `EXPORT_RULE` stays: nothing that was in an archive goes. One DECISIONS line for the fee.
- The new columns are one on each of three tables: `ads_assets.country`, `ads_accounts.cap_reading`, `ads_settings.port_owed`.
- The table is `keep` in `tenant-tables.ts`, so it needs no entry in `restore/versions.ts`. The two titles of `tenant-tables.test.ts` become "87 keep in all" and "65 restore, 82 keep" (the baseline gets the new names). `ADMIN_NO_DELETE` of `packages/db/test/tenant/base-tables.test.ts` gets the table. `packages/server/test/isolation/world.ts` gets its rows: K1
  counts 170 tables then. **When TADY is in `main`** (contract section 17, 6) four more tables are `keep`; since that merge (30 December 2026) the titles say 93 keep in all and 88 keep, and K1 counts 176 tables. The number is always that of the code in front of you plus one; a title that does not fit is corrected, never the list.

**The customer pays the country fees (30 December 2026)** (it wins over the lines above; contract section 11, rules CF1 to CF12):

- Three columns more in 4116, all null, without a default; who writes them is named, this step writes none:
  - `ads_settings.country_fees_at timestamptz`: when the workspace first accepted terms that hold the sentence on country fees (19d). Check: null unless `terms_version` is set.
  - `ads_platform_fee_days.customer_minor bigint` and `customer_rate_ppm integer` (22e): both null or both set; `customer_minor` is what was really taken, from 0 and never above `fee_minor`; `customer_rate_ppm` 1 to 1,000,000; set only where `known` is true and `country` is not `unassigned`. **Null is "our cost", 0 is "rounded to nothing".**
- **In the export**: `customer_minor` and `customer_rate_ppm` are named, for they are the customer's own line; `rate_ppm` and `fee_minor` stay left out. `country_fees_at` is named beside `terms_at`. The columns left out stay the same four.
- `lockSettings` (core/settings.ts) answers `countryFeesAt` beside `termsVersion`; nothing else of it changes.
- (30 December 2026, contract section 11, CF15) A fourth column in 4116: `ads_settings.percent_on_all_at timestamptz`, null, without a default, written by 19d. Check: null unless `country_fees_at` is set. Named in the export beside it; `lockSettings` answers `percentOnAllAt`.

## Done when

- each new check with one row that breaks it: one of the two set alone, above `fee_minor`, on a row `unassigned` and on one with `known` false, a rate of 0, `country_fees_at` without a version, `percent_on_all_at` without `country_fees_at`; the archive holds the customer's part of a planted row and not our fee
- `ads-platform-fees.test.ts`: every check of the table with one row that breaks it; another tenant's rows are not seen, not written, not deleted
- `pnpm test packages/db`; both `db:migrate` commands twice; `pnpm check:migrations`; `pnpm kpi:k1 --gate`
- a place's label of 500 characters is kept letter by letter, one of 501 or with a lone surrogate is refused and no row is written, a picture's is cut as before
- each check of the three new columns with one row that breaks it
- `packages/server/test/export/export-secrets.test.ts` and `packages/server-admin/test/lifecycle/export-ads.test.ts` pass, the second with a planted fee: the archive holds the day's spending, neither our rate nor our fee, and its manifest names the four columns left out
- cleaning of fee days 24 and 26 months old; `linear.test.ts` and `locks.test.ts` with the new table
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-platform-fees.test.ts packages/server/test/advertising/keep.test.ts
  packages/server/test/advertising/locks.test.ts packages/server/test/advertising/linear.test.ts` passes
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS04b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Who writes the rows (TADSS22d, 09b).

## Review

By an agent that did not see the work, on Fable at high effort. A new tenant table: read it as another tenant, as staff, through a restore and through
the deletion of a tenant. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the new tenant table `ads_platform_fee_days` (tenant isolation, rights). The review report has the line `Review model:`. Only when it ran on
Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS04b | second look at the new tenant table `ads_platform_fee_days` (tenant isolation, rights) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS04b'` |
```
