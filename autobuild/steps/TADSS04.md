# TADSS04 · Tables: mirror, found assets, figures, readings

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1111, Q41.1115, Q41.1116. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1111 Q41.1115
  Q41.1116`

## Outcome

What exists at a platform, what we found or uploaded there, what it cost per day, and how far a reading got have their tables.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md, section 7: the rows 4113, 4114 and "Indexes beyond keys"
- packages/db/migrations/tenant/4110_ads_accounts.sql, 4112_ads_changes.sql and their tests (the style)
- `WireObject`, `WireFigure` in packages/server/src/advertising/wire.ts or autobuild/specs/part-41/wire.ts.txt

## Owns

- packages/db/test/tenant/base-tables.test.ts: two names in `ADMIN_NO_DELETE`
- packages/db/migrations/tenant/4113_ads_objects.sql, 4114_ads_figures.sql
- packages/db/test/ads-objects-tables.test.ts
- added lines in the shared lists, as TADSS03a

## Do not change

- 4110 to 4112 unless a mistake shows.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Columns: Q41.1115, Q41.1116 and design section 7.
- Added by the plan: `ads_objects.end_day_moved boolean not null default false`, true only when `budget_since` is set: it carries
  `GuardItem.since.endDayMoved` (NOTES section 8, TADK), which only `itemAfter` may set. And `ads_objects.plan_last_day date`, the
  last day of the launched plan for that campaign (`PlanCampaign.endDay`), set by launch and record: the end day at the platform is
  another thing. **`ads_objects` has no column `platform`**: `LiveObject.platform` comes from the account's row.
- `ads_figures.level` is one of `account`, `campaign`, `ad_group`, `ad`, `keyword`. `account` is needed at TikTok, where campaigns
  of other kinds spend without appearing in the list of objects (NOTES, TADT).
- Checks: `kind` (`campaign`, `ad_group`, `ad`, `keyword`, `lead_form`, `conversion`), `status`, `review`, `paused_by`, asset `kind`
  and `state`; `ads_reads.kind`: the four of the spec and `terms` (TADP, from the start); money, views and clicks >= 0;
  `budget_since` and `budget_previous_max` set together; `edits` an array; marker `^[a-z2-7]{12}$`; external ids 1 to 200
  characters, as `ads_accounts` and `ads_changes` have them (4110, 4112): what can be recorded can be mirrored.
- `platform_leads numeric(14,4)`; `platform_value_minor` may be null.
- Indexes: `(tenant_id, account_id, parent_id)`, `(tenant_id, account_id, marker)`, `ads_figures (tenant_id, day)`.
- **For later steps, from the start** (a DECISIONS line): `ads_reads.report_id text` (at most 500 characters: the report under way,
  an id a request may name, TADSS10a); `ads_objects.unconfirmed_since timestamptz` (we cannot vouch that it is paused, TADSS17b);
  `ads_objects.budget_alarm_on date` (TADSS14b); `ads_objects.status` also allows `ready`, only for kind `conversion`
  (`noteConversion`, TADSS10a); `ads_objects.data` is an object of at most 64 KiB; `ads_assets.asset_key` is free text of 1 to 200
  characters, because TADC writes `results:<…>`.
- What design section 7 already names (`structure_read_at`, `read_back_at`, `missing_reads`, `seen_at`, `data`) is not made twice.
- **Who may delete** (as TADSS03a and 03b; a DECISIONS line): on `ads_figures` and `ads_reads` **`erp_client` keeps DELETE** for its
  daily cleaning (`core/keep.ts`, TADSS22a, Q41.1119: 25 months, 90 days), revoked from `erp_admin`. On `ads_objects`,
  `ads_budget_days` and `ads_assets` DELETE is **revoked from both**: an object that is gone is `removed`, a budget day is what the
  guard counts, and a forgotten asset becomes `state` `none` (TADSS09b). `tenant_fn.purge_tenant` needs no grant.
- **After TADSS03a and 03b**: name every constraint, as 4110 to 4112 do, and compare the **name** in the test, with one case that
  reads the checks from the catalog and fails for one without a case. `packages/db/test/tenant/base-tables.test.ts` compares the
  rights of both roles exactly: put `ads_figures` and `ads_reads` into its list `ADMIN_NO_DELETE`. Counters are `integer`, not
  `smallint`. The five new tables raise the counts in `tenant-tables.test.ts`.

## Done when

- `ready` is refused for a campaign and accepted for a conversion; `results:x` is a key
- both `db:migrate` commands run twice without a change
- `ads-objects-tables.test.ts`: one row per constraint, `protect` for all five, the rights of both roles exactly as named, 10^15
  clicks fit
- `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-objects-tables.test.ts packages/db/test/tenant-tables.test.ts`
  passes, and so do the other commands of the plan for this step: `pnpm db:migrate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS04` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS04` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Reading and writing the rows (TADSS10a, TADSS14, TADSS22a).

## Review

By an agent that did not see the work, on Opus at high effort. Tenant isolation as in TADSS03a; and whether each member of
`WireObject` and `WireFigure` that the guard needs has a column. A reviewer does not run the full `pnpm verify` (contract section
1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS04 | second look at the tables `ads_objects`, `ads_budget_days`, `ads_assets`, `ads_figures`, `ads_reads` (tenant isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS04'` |
```
