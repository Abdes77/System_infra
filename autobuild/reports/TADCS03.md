STATUS: DONE

# TADCS03 · Tenant tables

Migration `tenant/4160_ads_results.sql` makes the nine tables. Each has `tenant_id` first in its key, `tenant_fn.protect`,
`created_at`, `updated_at`, restore kind `keep`, a row factory and a Drizzle table.

## Done when

1. **Both migrate commands run twice without a change.** `pnpm db:migrate` and `pnpm db:migrate --target test`, each twice in a
   row at the end: `migrate: ok, 0 file(s) applied` four times. The first run of each had said `applied tenant/4160_ads_results.sql`.
2. **`ads-result-tables.test.ts`.**
   - One or more refused rows per check, compared by the constraint's name; a further case compares the names with the catalog, so a
     check without a case fails.
   - Each unique key: two rows without `record_id` stand, one hash stands for two origins, a deleted sale is held by `sale_hash`.
   - All eight states with their columns, and the legal nulls: only the "never" columns refuse a null.
   - Tenant B, and nobody, see and change nothing, as `erp_client` and as `erp_admin`.
   - Rights of both roles: select, insert, update, delete, nothing else. `erp_dispatch` has none.
3. **Drizzle equals the catalog.** Columns, types, nulls, defaults, keys and check names: `packages/db/test/tenant/base-tables.test.ts`
   (existing, covers every table). Indexes and unique constraints: the new test. The counts in `tenant-tables.test.ts` went from
   38 to 47 and from 36 to 45 `keep`.
4. **The commands of the brief**
   - `node autobuild/steps/tadc-checks.mjs free`: `free: 2 files read`, `tadc-checks free: ok`
   - `node autobuild/steps/tadc-checks.mjs tests packages/db/test/ads-result-tables.test.ts packages/db/test/tenant-tables.test.ts`:
     `Test Files 2 passed (2)`, `Tests 122 passed (122)`, `tadc-checks tests: ok`
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (2546 cases, 0 failed; tenant tables covered 105 of 105; tenant procedures covered 225 of
     225; tenant jobs covered 49 of 49)`
   - `node autobuild/steps/tadc-checks.mjs scope TADCS03`: `tadc-checks scope: ok`
5. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each exit 0, `verify: ok`.

Also run:
- `packages/db/test/contract`, `packages/db/test/restore`, `snapshot.test.ts`, the server tests for client role, tables and tenant
  restore, `server-admin` export-delete and restore, and `tools/rehearse`: 38 files, 2,213 tests passed. This run was before the last
  edit, which changed one comment in `tenant.ts`.
- The new test and `base-tables.test.ts` on the split databases (`ERP_TEST_ENV=split`): 124 passed.

The full `pnpm verify` was not run: it is the track session's (TADC-common.md section 1).

The first run of `check` and of K1 was red for one reason: a comment of mine in `tenant.ts` had the word "import" before a bracket, and the
`no-eval` check reads that as a call. The comment was reworded; both were run again and are green.

Rule 14: nothing generic to look for (platform tables). Used what is there: `tenant_fn.protect`, the restore manifest, the row factories
and the helpers of `packages/db/test/contract/support.ts`. No dependency added, no code copied.

Provides:
- Tables of schema `tenant`, and their Drizzle tables in `packages/db/src/schema/tenant.ts`: `adsResults`, `adsResultLinks`,
  `adsResultPeople`, `adsResultLooks`, `adsResultDenied`, `adsResultSettings`, `adsResultTargets`, `adsResultTies`, `adsResultImports`.
- Conflict targets for `on conflict`: `(tenant_id, event_key)`; `(tenant_id, type_id, record_id, kind)`; `(tenant_id, sale_hash, kind)
  where sale_hash is not null` (a partial index: the `where` must be written); `(tenant_id, account_id, kind, number)`.
- Row factories of the same nine names in `packages/db/test/tenant-rows.ts`.
- What a writer must know:
  - `seen_at`, `said_at`, `next_at`, `until`, `began_at`, `ours` and all other instants have no default: the writer gives them.
    `updated_at` has no trigger: the writer sets it on each update.
  - Every `jsonb` column takes an object, `choices` a list. A cursor is an object too, and an empty one is SQL null, never JSON `null`.
  - `error` keeps the platform's own code as it comes.
  - An erasure sets `erased_at` and empties `person_ref`, `origin_id` and `denied_by` in one statement; `sale_hash` is set in the
    same statement that empties `record_id`.

Deviations:
- "`reason` and codes `^[a-z][a-z0-9_]{0,59}$`" is a check on `reason` only. `why` has its closed list. The code inside `error` is
  **not** checked: the wires return the platforms' own codes (`5615`, `40001`, `100/33`, `DATE_TOO_EARLY`), and the check would
  refuse a legal row. Its size is bounded by the 4 KiB.
- Added beyond the brief's list: the `jsonb` columns hold an object (`choices` a list); `event_key` and `feed_cursor` are 1 to 100
  characters (Q41.1111 asks for a length on every text).
- The lines for `docs/DECISIONS.md` stand below, not in the file: this step ran in a worktree (TADC-common.md section 3).

Also changed: `autobuild/kpi.json`, written by `pnpm kpi:k1 --gate` (the line of K1).

Lines for docs/DECISIONS.md: (under `## Final build, track TADC`, which the file does not have yet)
- TADCS03: defaults 1, 4, 5, 6, 25, 26 and 28 of the plan (`autobuild/steps/TADC-common.md` section 4) are built as columns, keys and two more tables (`ads_result_ties`, `ads_result_imports`) in `tenant/4160_ads_results.sql`; all nine tables are `keep`, because a restore must not send a result again nor undo a "no".
- TADCS03: `ads_result_settings.set_by` and `updated_by` are staff ids (uuid): `set_by` is who named the binding and null when the rule found it, `updated_by` is null for a job; the spec gives no type.
- TADCS03: the code inside `error` is not checked by the database, because the platforms' own codes (`5615`, `100/33`, `DATE_TOO_EARLY`) are kept as they come and a refused row would lose a result; only `reason` has the pattern of our own codes.
- TADCS03: `ads_result_targets.ours` has no default, so no writer can call a foreign target ours by leaving it out.

Open points for the reviewer and later steps (nothing here blocks):
- A row with `record_id` **and** `sale_hash` null is legal, because the brief asks that such rows stand. Default 1 then rests on
  TADCS13a: a row emptied without its hash would let a restored sale get a second result.
- `choices` is held to 64 KiB. Fifty choices with ids of 500 and names of 200 four-byte characters come to about 66 KB: TADCS10b
  should cut the list by size as well as by number.
- `platform` has no `amazon`: an origin of Amazon gives no row here, so the scan (TADCS09d) has to pass over it.
- TADCS10b speaks of the claim id of a route. No column holds one; whether one is needed shows when TADS's `4119` is merged.
- The migration is applied to this machine's shared databases `erp_dev`, `erp_test`, `erp_test_tenant` and `erp_test_tenant_b`. A checkout
  without 4160 (the worktrees of TADCS02a and 02b) fails `tenant-tables.test.ts` on them until it has this step. If the review
  changes the file, these databases have to be made anew.

Skipped: none. No live check belongs to this step.

Verify: exit 0 in 1229 s (1617 test files, 62972 tests; joined run of TADCS02a, TADCS02b, TADCS03, TADCS04, TADCS05a, TADCS06, TADCS09b, TADCS10a)
