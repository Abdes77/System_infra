# TADPS03b · [after TADS] Tenant tables: a tenant's rules, decisions, recorded sums, staged words [REVIEW ON FABLE, see PLAN_NOTES]
Mark: after TADS. It needs of TADS the tables `tenant.ads_accounts` and `tenant.ads_reads` (4110, 4113 or 4114), which this
migration changes.

Requirements: Q41.1307, Q41.1306, Q41.1318. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1307 Q41.1306 Q41.1318`

## Outcome

What was decided on which day and why is kept once and cannot be rewritten; a tenant can have rules of its own; an account
remembers what its daily budgets added up to.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1306, Q41.1307, Q41.1318, Q41.1324, Q41.1327
- the migrations of TADS that make `ads_accounts`, `ads_reads`, `ads_changes`
- docs/HOWTO.md: "Add a migration", "Add a tenant table", "Add an online step"
- packages/db/src/tenant-tables.ts and packages/db/test/tenant-rows.ts: the lines of `ads_*`

## Owns

- packages/db/migrations/tenant/4130_ads_policies.sql
- packages/db/test/ads-policies-tables.test.ts
- added lines: packages/db/src/schema/tenant.ts, src/tenant-tables.ts, test/tenant-rows.ts, test/tenant-tables.test.ts (the
  counts), test/client-role.extras.json
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Any applied migration of TADS.
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Tables, columns, sizes and rights: Q41.1307. `pace_sums` has a check that it is an array and at most 16 KiB. `first_active_at`
  and the kind `terms` only if `main` does not have them.
- **Differs from the spec: the migration fills nothing.** Work on existing tenant rows is an online step (docs/HOWTO.md), and none
  is needed: `first_active_at` is kept by TADS's record, and an account without an entry gets its first one from the next
  structure read (TADPS05b). Until 48 hours later it is held to the half, the stricter side. A line in docs/DECISIONS.md.
- `ads_decisions`: the app roles have `select, insert, delete` and no update; a test tries it as both roles. All `keep`: a restore
  must not forget what was decided or bring an old rule back.
- **Added by the plan: `tenant.ads_term_sums`** (`tenant_id, account_id, campaign_id, term_id`), the sums of one reading of search
  words, which has no place in a column of 64 KiB: `spend_minor`, `clicks`, `leads numeric(14,4)`; `term_id` 32 hex characters;
  **no text**. Protected, app roles `select, insert, update, delete`; in `TENANT_TABLES` as `keep` (never rewound: its rows belong
  to the cursor in `ads_reads`, which is `keep` too; confirm that). TADPS11b empties it at the end of a reading.
- No foreign key inside the tenant when TADS's tables have none.

## Done when

- main's stricter K1 (since pull request 184): every new table of this step that names a tenant is in the fingerprint of `whole.ts`
  of the isolation suite
- both `db:migrate` commands run twice without a change
- `ads-policies-tables.test.ts`: one row per constraint, the unique key of a decision, tenant B sees and changes nothing, no
  update of a decision for either role; a term id that is no hash is refused
- the Drizzle definitions equal the catalog; `proof K1` passes
- `node autobuild/steps/tadp-checks.mjs tests packages/db/test/ads-policies-tables.test.ts packages/db/test/tenant-tables.test.ts
  packages/db/test/tenant` passes, and so do `pnpm db:migrate`, `pnpm test packages/db`, `node autobuild/steps/tadp-checks.mjs
  proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS03b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS03b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Writing `pace_sums` (TADPS05b), reading rules (TADPS06b).

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required for a change to isolation. Look at:
isolation: two tenant tables, their rights and restore kinds. Both report files and the line `Reviewed on:`: contract section 2. A
reviewer does not run the full `pnpm verify` (contract section 1).
