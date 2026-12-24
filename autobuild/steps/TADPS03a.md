# TADPS03a · [after TADS] Platform tables: rule sets, defaults, lists [REVIEW ON FABLE, see PLAN_NOTES]
Mark: after TADS. It needs of TADS the lists `ADS_DUE_KINDS` and `ADS_ALARM_CODES` with their checks (4115, 4118) and its lines in
the shared lists of `packages/db`; the two new tables alone would need nothing, but a migration is no pure code of our own folder.

Requirements: Q41.1308, Q41.1309, Q41.1311. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1308 Q41.1309 Q41.1311`

## Outcome

Rule sets are stored under numbers that never change, one number is in use for everybody, and a tenant's process can read them and
nothing else.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1308, Q41.1309, Q41.1311, Q41.1312
- packages/db/migrations/platform/3791_module_setting_presets.sql and every place that names it (`grep -rl module_setting_presets
  packages`)
- docs/HOWTO.md: "Add a migration", "How to add a definer function"
- packages/server/src/advertising/policies/{format,defaults}.ts; packages/db/src/ads-lists.ts

## Owns

- packages/db/migrations/platform/4131_ads_rule_sets.sql
- packages/db/migrations/platform/4132_ads_rules_lists.sql, only for entries that `main` does not have
- packages/db/test/ads-rule-sets.test.ts, packages/db/test/ads-lists.test.ts (or TADS's test of the same lists, added to)
- added lines: packages/db/src/schema/platform.ts, src/{platform-api,contract}.ts, test/client-role.extras.json,
  packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/{client-functions,platform-api}.test.ts if
  they count
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Any applied migration; 4115, 4118.
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Tables, functions and sizes: Q41.1308. `erp_client` has no right on the tables; the two functions take no tenant and give only
  what Q41.1308 names. `erp_admin` writes as the presets do.
- The migration writes rule set 1 as JSON text and the row `policies`; the test compares its hash with `RULE_SET_1_HASH` and its
  value with `RULE_SET_1`.
- The trigger refuses update and delete of a rule set also for the owner of the table; it follows the rules for helper functions.
- If all entries of Q41.1309 are in `main` already, `4132` is not written, and a line in docs/DECISIONS.md says so. The comparison
  of both lists of a fresh database with `ADS_DUE_KINDS` and `ADS_ALARM_CODES` exists either way.

## Done when

- main's stricter K1 (since pull request 184): every new table of this step that names a tenant is in the fingerprint of `whole.ts`
  of the isolation suite
- both `db:migrate` commands run twice without a change
- an update and a delete of a rule set are refused for each role; two inserts of one number: one wins
- the client role reads through the functions and gets "permission denied" on both tables
- `pnpm test packages/db/test/security` and `proof K1` pass
- `node autobuild/steps/tadp-checks.mjs tests packages/db/test/ads-rule-sets.test.ts packages/db/test/ads-lists.test.ts
  packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts` passes, and so do
  `pnpm db:migrate`, `pnpm test packages/db`, `node autobuild/steps/tadp-checks.mjs proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS03a` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS03a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- `storeRuleSet`, `rulesFor` (TADPS06b). Tenant tables (TADPS03b).

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required for a change to isolation. Look at:
isolation: two platform tables and the definer functions a tenant's process may call. Both report files and the line `Reviewed
on:`: contract section 2. A reviewer does not run the full `pnpm verify` (contract section 1).
