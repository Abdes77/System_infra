STATUS: DONE

TADSS03b: the tenant tables `ads_plans`, `ads_plan_versions` and `ads_changes` (migration 4112). No code reads or writes them yet.

Verify: exit 0 in 1126 s (1559 test files, 59619 tests)

This is the second full run. The first ended red after 1213 s on one test outside the track: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff ...", timed out at 120 s. The file passes alone (40 of 40, 20.7 s), and three earlier findings name the same timeout. It is in `autobuild/FINDINGS.md` as TADS-F1. Between the two runs I ran that file alone once more, so that it deleted the closed test tenants earlier runs had left (54 s). No code or test changed between the runs.

## Done when

- `pnpm db:migrate` and `pnpm db:migrate --target test`, each run twice: 1 file applied, then `migrate: ok, 0 file(s) applied` for both.
- `packages/db/test/ads-changes-tables.test.ts`, 96 tests:
  - each check refuses its wrong value, compared by the **name** of the constraint; one case reads the checks from the catalog and fails for one without a case;
  - for each of the nine states: which of `wait_reason`, `cancel_reason`, `external_id`, `partial`, `open_step` and a need it accepts; `holds_account` in `waiting` and `failed`; an update that leaves columns of the old state behind is refused;
  - `open_step` in each state, with 301 characters, with another member, with a member missing or of the wrong type;
  - fifty inserts of one `change_key`: 1 accepted, 49 refused by `ads_changes_change_key_key`, one row left (see Deviations for how they run);
  - neither role can update a version, also not with `on conflict do update`; the rights of both roles on each table are exactly those named; DELETE tried by each role;
  - `protect`: row security on and forced; tenant B sees, changes and deletes nothing of tenant A, and cannot plant a row there.
- `pnpm test packages/db`: exit 0, 109 files, 3152 tests.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2538 cases, 0 failed; tenant tables covered 103 of 103; ...)`.
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-changes-tables.test.ts packages/db/test/tenant-tables.test.ts`: 104 passed, `tads-checks tests: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tads-checks.mjs free`, `scope`, `attacks --step TADSS03b`: ok each (no attack case names this step).
- `node autobuild/steps/tads-checks.mjs save TADSS03b`: the Verify line above; `verified TADSS03b`: ok.
- Extra: with `ERP_TEST_ENV=split` (two tenant databases) the new test and `packages/db/test/tenant`: 226 passed.

Rule 14: no search made; these are tenant tables, platform code. Reused `tenant_fn.protect`, the restore manifest, the row factories and the helpers of `packages/db/test/contract/support.ts`.

Deviations: six; all but the last two have a line in docs/DECISIONS.md.
- `attempt` is `integer`, not `smallint` as in design section 7: a smallint would end at 32,767, and the brief wants no upper bound.
- Checks the brief does not name: a draft has no `running_version`, a running plan has one, and it is never above `current_version`; `sent_at` needs `first_sent_at`; `missing_reads` >= 0; the plan's `hash` is 64 lower-case hex characters; `external_id` has 1 to 200 characters; `problems` is a list.
- No default for `raising`, `state`, `problems` and `facts`: the writer must give them.
- `packages/db/test/tenant/base-tables.test.ts` changed, outside "Owns": it demanded that `erp_admin` holds on every tenant table what `erp_client` holds, except on a list of tables staff only read. It now also names the three tables where `erp_admin` lacks DELETE alone, as the brief settles it, and checks that `erp_client` has it. The comparison is still exact. The text of tenancy §1.7 ("`tenant` as `erp_client`") was not changed; it already differs for `signin_policy` and others.
- The fifty inserts run over ten connections that start together, five each, so at most ten are open at the same instant. Fifty connections would take half of the 100 the shared database allows, beside the other test files.
- `ads_plan_versions` has `updated_at`, because Q41.1111 asks for it on every table, although a version never changes.

Provides: `adsPlans`, `adsPlanVersions`, `adsChanges` in `packages/db/src/schema/tenant.ts` (Drizzle tables; times as `Date`).
- A change written twice is refused with `constraint_name` `ads_changes_change_key_key` (SQLSTATE 23505), or use `on conflict (tenant_id, change_key) do nothing`.
- Row factories of the same table names in `packages/db/test/tenant-rows.ts`; the one of `ads_changes` is a `ready` change.
- `ads_plan_versions` cannot be read `for update` (no UPDATE right): lock the row of `ads_plans`.
- All three are `keep` in `TENANT_TABLES`; the counts in `tenant-tables.test.ts` went from 42 to 45 (and 40 to 43).

For the reviewer and later steps:
- Left to code, not checked by the database: `next_at` in `waiting`, `error` in `failed`, `attempt` >= 1 once sent, and that a transition is allowed at all (TADSS15a).
- `erp_client` can delete a change in flight; that only old, finished ones go is a rule of `core/keep.ts` (TADSS22a). A deleted change frees its key.
- For TADSS22a: a plan has no column for when it ended. `updated_at` is never earlier than the end, so cleaning by it deletes late, never early.
- `autobuild/kpi.json` changed through `pnpm kpi:k1 --gate`. `autobuild/state.json` was already changed when I started; I did not edit it.

Size: about 360 lines of code (174 SQL, 178 Drizzle, 4 manifest) + about 700 of tests.

Skipped: none. No live check and no screen in this step.
