# TADSS03a · Tables: settings, accounts, limits, months

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1111, Q41.1112, Q41.1113. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1111 Q41.1112
  Q41.1113`

## Outcome

The four tables that say whether a tenant advertises, through which accounts, and up to how much exist, protected, classified for a
tenant restore and covered by the isolation tests.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 650 to 700 (section 7: head and the rows 4110, 4111)
- docs/HOWTO.md: "Add a migration", "Add a tenant table"
- a pattern for a tenant migration with checks: packages/db/migrations/tenant/3740_integration_oauth.sql; its Drizzle part at the
  end of packages/db/src/schema/tenant.ts; packages/db/test/tenant-rows.ts (the last three factories);
  packages/db/test/tenant-tables.test.ts lines 60 to 130; packages/db/test/inbox-tables.test.ts lines 1 to 120 (a table test)

## Owns

- packages/db/migrations/tenant/4110_ads_accounts.sql, 4111_ads_limits.sql
- packages/db/test/ads-accounts-tables.test.ts
- added lines: packages/db/src/schema/tenant.ts, src/tenant-tables.ts, test/tenant-rows.ts, test/tenant-tables.test.ts (the counts),
  test/client-role.extras.json only if a check asks

## Do not change

- Any other migration; `packages/db/test/contract/**`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Columns: Q41.1112, Q41.1113 and the rows of design section 7. No foreign key inside the tenant (Q41.1111). `updated_at` is set by
  the writer.
- Added by the plan: `ads_accounts.booked_through date` (the last day whose spending was booked, Q41.1173) and
  `ads_accounts.access_error_at timestamptz` (the first `auth` or `permission` error not yet answered by a success, Q41.1123), and
  `ads_accounts.first_active_at timestamptz`, set once by the record of the first applied `set_status active` (TADP needs it); and
  `ads_limits.split_minor bigint`, only on the row of the tenant's budget (`scope_id` = tenant id), null until a split: the total
  the limits of the accounts were last split from (TADSS12a: without it nobody could say how a changed share moves them).
- Checks: the six platforms; `state`, `origin`, `status`, `mode`, `set_by` as closed lists; `needs` and `stop_cause` as codes
  `^[a-z][a-z0-9_]{0,59}$`; money >= 0; currency `^[A-Z]{3}$`; month `^\d{4}-(0[1-9]|1[0-2])$`; text lengths (name 200, external ids
  200, time zone 64, stop reason 500, domains and bindings 64 KiB); a managed row has no `connection_id`, a connected one has it
  unless closed; `terms_version`, `terms_by`, `terms_at` set together; `peak_month` and `peak_minor` set together;
  `ads_settings.budget_minor` and `budget_currency` together, the ceiling likewise.
- The two partial unique indexes of Q41.1112. "Active and managed" means `origin = 'managed' and status <> 'closed'`, so a second
  request cannot start beside a first.
- All four are `keep`: rewinding who may spend would open a limit.
- `ads_accounts.needs_who text` (`tenant`, `staff`) and `needs_from text` (the operation that said so, 1 to 60 characters), both
  null unless `needs` is set: a need that came from a read ends when that read works again (TADSS10b).
- `ads_accounts.closed_at timestamptz` (asked by TADO), set exactly when `status` is `closed`: a check.

## Done when

- `pnpm db:migrate` and `pnpm db:migrate --target test` run twice without a change
- `ads-accounts-tables.test.ts`: each check refuses its wrong value (table-driven, one row per constraint), each unique index,
  `protect` (tenant B sees and changes nothing), defaults, the privileges of both roles
- the Drizzle definitions equal the catalog (packages/db/test/tenant/base-tables.test.ts)
- `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-accounts-tables.test.ts packages/db/test/tenant-tables.test.ts
  packages/db/test/tenant` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS03a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS03a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Any code that reads or writes the tables (TADSS11a, TADSS12a). The platform tables design section 7 lists under 4110: TADSS05a,
  TADSS05b, TADSS05c.

## Review

By an agent that did not see the work, on Opus at high effort. Tenant isolation: every table keyed and protected, no privilege too
many, the restore kind right. Try each constraint by hand in `psql`. A reviewer does not run the full `pnpm verify` (contract
section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS03a | second look at the tables `ads_settings`, `ads_accounts`, `ads_limits`, `ads_months` (tenant isolation, what bounds spending) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS03a'` |
```
