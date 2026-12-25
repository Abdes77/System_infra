No changes needed.

No file was changed by this review, inside or outside `autobuild/` (only this report was written). The full `pnpm verify` does not have to run again for the review.

## What was reviewed

The step's own work, found with `git log` in the range `e01376d6f..7d6c6c26d` (all of it in commit b1e6d0180, unchanged since except by the merge of main):
`packages/db/migrations/platform/3120_region_sync.sql`, `packages/db/src/schema/platform.ts` (six tables), `packages/db/test/regions/{mark-triggers.ts,marks.test.ts,triggers.test.ts}`, `packages/server/test/regions/eu-statements.test.ts`, `packages/server-admin/src/restore/outside.ts` (five entries), `packages/server/test/isolation/world.ts` (five fingerprint entries), `packages/server/test/isolation/client-functions.test.ts` (eight names), seven lines in `docs/DECISIONS.md`. The other commits of the range (merge of main 1e510a2c6, `kpi.test.ts`, `export-delete.test.ts`, `tools/accept`) are not this step's and were not reviewed here.

Frozen contract files: the step changed none. The range shows `docs/contracts/configuration.md`, `docs/contracts/records.md` and `docs/contracts/tenancy.md` as changed; each of those changes came with the merge of main (1e510a2c6; main's commits 3854cd840, 7bd820a00 and the T15K work), not with this step. Nothing under `packages/db/test/contract` or `packages/server/test/contract` changed in the range.

## Commands run (all on the present code)

- `pnpm db:migrate` twice: exit 0, exit 0 (0 files applied); `pnpm check:migrations`: exit 0, 213 migration files.
- `pnpm test packages/db/test/regions/triggers.test.ts packages/db/test/regions/marks.test.ts packages/server/test/regions/eu-statements.test.ts`: exit 0, 3 files, 28 tests, 10 s.
- `pnpm test packages/db/test/security packages/server-admin/test/restore/outside.test.ts tools/standby/test/tables.test.ts`: exit 0, 8 files, 106 tests.
- `pnpm test:contract packages/db/test/contract`: exit 0, 7 files, 1,547 tests.
- `pnpm test packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/portal.test.ts packages/db/test/regions`: exit 0, 13 files, 262 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run, as the brief says: the full `pnpm verify`, any `kpi:` command. The builder's log of run 8 (`.tmp/ts7e-verify-s01-run8.log`) was read: `EXIT 0 after 3582 s`, 2,652 files and 114,571 tests passed; `git diff 782f41ec6 7d6c6c26d` outside `autobuild/` is empty, so that run is of this code.

## The functions a region's copy is made from, read from the catalog by hand

| Function | Tables and columns it reads | Trigger |
| --- | --- | --- |
| `resolve_host` | `tenant_domains` (hostname, status, tenant_id); `tenants` (id, status, database_id, region, name, branding) | both, every column in the `when` (`tenants.id` exempt: never changes) |
| `tenant_runtime` | `tenants` (status, database_id, plan_key); `plan_features` (plan_key, feature_key); `plans` (key, limits); `tenant_overrides` (features, limits, grace_until, grace_days); `tenant_billing` (past_due_since, billing_user_id) | all; overrides compares the whole row but the three note columns |
| `billing_state` | `tenants`, `plans` (billing_policy), `tenant_overrides` (billing_policy, grace_days, shut_days, grace_until, shut_until), `tenant_billing` (past_due_since, trial_ends_at, trial_offer_id), `billing_policy` (six columns), `auth.subscription` (reference_id, status, trial_end, period_start, trial_start, id), `trial_offers` (id, features_off, limits) | all; the policy trigger follows the function's rule (the overrides' name, else the plan's, else `default`, which stands in for a name without a row) |
| `auth_subscription_seats` | `auth.subscription` (seats, reference_id, status, period_start, id) | yes |

None of the four calls another function of ours today. The three exemptions of `NO_COLUMN` hold: the foreign keys of `tenants.plan_key` and `tenant_billing.trial_offer_id` have no `on update cascade`.

## Questions of the brief, answered

- **Can a mark be lost?**
  - A rolled-back change leaves none and a committed one leaves its own (tested). A cascade works too: deleting a person removes the sessions by the foreign key and each leaves its revocation row and mark (tried by hand in a transaction that was undone).
  - `truncate`: no row trigger fires. No source file truncates one of these tables on a primary (`tools/standby/setup.mjs` truncates the standby). The application roles hold no `TRUNCATE` right (contract 1.5). The head of the migration says it.
  - `session_replication_role`: only a superuser can set it; no source file does. On the standby the triggers rightly do not fire and the marks arrive by the copy (all six tables have a primary key and are published; `tables.test.ts` passes). The identity sequence of `region_marks` is the first in schema `platform`; the switch-over already sets every sequence owned by a column (design 2.7 point 5) and `standby:migrate` already moves the standby's sequences ahead and deletes the standby's own inserts (`tools/standby/seeds.mjs`), so a migration that fires a trigger on the standby first does not stop the copy.
  - A later function that reads a new table or column: `triggers.test.ts` fails, also through another function and for a disabled trigger (its cases 2 and 3 prove it).
  - A dump and restore loads the data before the triggers exist and `copy` keeps the given ids of an identity column: no double marks.
- **Can a trigger make a sign-in fail or wait?**
  - No lock: the marks are plain inserts, no new table has a foreign key or a second unique key, the triggers only read `tenants`, `regions`, `member`, `session`, which a row lock of `lockTenant` or of `regions:set` does not hold up. The one `on conflict do nothing` (a revocation) has the key (tenant, session): two transactions can only meet there on the same session row, which they already wait for.
  - No refusal: the trigger functions run with the migrator's rights (fired without an `EXECUTE` check; tested through `auth_session_insert` as `erp_client` and directly as `erp_admin`), a missing or unknown tenant returns at once, no cast can fail (`organization_id`, `reference_id`, `tenant_id` are `uuid` columns), the kind is always one of the six literals.
  - The sequence `platform.region_marks_id_seq` has no right for any application role (read from the catalog), so staff SQL cannot set it back and make inserts collide.
- **EU cost:** `region_of_tenant` ends after the one read of `tenants` by its key (`pg_stat_xact_user_tables`: one index scan, nothing else; tested). A session without a tenant reads nothing.

## Checked and found right

- Correctness of each row of the brief's table against the SQL, for `na` and `ca`: moves (`na` to `ca`: `tenant` only; to `eu`: `removed` only; from `eu`: `tenant`, `members`, `sessions`), a row that goes from one tenant to another marks both, the client's credential only, quiet transactions mark nothing and note no revocation.
- Security: `revoke all` by name on the six tables; no application role may execute any of the ten functions; definer functions have the fixed search path with `pg_temp` last and schema-qualified types (`packages/db/test/security` passes); `tg_argv` comes from the trigger definition only. The `erp.region_quiet` setting can be set by any SQL session: the builder lists it under `For THREAT_MODEL`, which is the right place.
- Tests are honest: `marks.test.ts` compares its list of columns with the `when` clauses in the catalog, so a column added to a `when` without a case fails; expectations are exact lists, not counts; nothing is mocked. `client-functions.test.ts` and `world.ts` only got entries added, nothing was loosened. `eu-statements.test.ts` counts real statements on both pools; that its numbers were taken before 3120 existed cannot be checked again (the builder says so), but the triggers add no statement to a pool either way.
- No stub, no TODO, nothing copied from elsewhere (`THIRD_PARTY.md` needs no row for this step; its four new rows in the range came with the merge of main).

## Notes for later steps (no defect of this step)

1. **`docs/contracts/tenancy.md` §1.7** says `erp_admin` holds table privileges on `platform` and `EXECUTE` on every `platform_api` function. Since 3120 it holds nothing on the six `region_*` tables and may not execute the eight `platform_api.region_mark_*` trigger functions (as already with `ads_manager_*`). TS7ES02a changes §3 of that contract anyway: it should add this sentence to §1.7, with its DECISIONS line.
2. **`platform.regions` has no marking trigger.** A change of `serving_region` (tried: `ca` from `na` to itself) moves every tenant of that region to another deployment without `removed` for the old one and without `tenant`, `members`, `sessions`, `databases` for the new. Today only the migrator can write the table, `regions:set` changes `open` only, and `packages/db/src/regions.ts` mirrors the table, so such a change needs a migration: that migration must mark the tenants itself. For TS7ES11 or the track of moves (TS7F) to write down.
3. **`triggers.test.ts` finds columns only through an alias** (`o.grace_until`). A function that reads a table without an alias is still checked for its three triggers, not for its columns. All four functions use aliases today; `docs/HOWTO.md` (the builder's `For docs`) should say "read through an alias".
4. **For TS7ES02a to 02c:** marks of a deleted tenant stay in `region_marks` (the `removed` one must); a session that begins and ends in another transaction during the last moment of a tenant's deletion can leave one revocation row for a tenant that is gone; `erp.region_quiet` must only ever be set with `set_config(..., true)` (for the transaction), never for a pooled session, or every later change on that connection is silent.
