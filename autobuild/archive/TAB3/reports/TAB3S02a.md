STATUS: DONE

# TAB3S02a: tables of modes, limits, applies and touches, and the two functions that read them

## Done when

1. **Migrations.** `pnpm db:migrate`, `--target test`, `--target split`: exit 0, 3, 3 and 4 files applied (4320 and 4321 platform, 4322 tenant, twice on split). Second run: `migrate: ok, 0 file(s) applied` three times.
   `pnpm test packages/db`: `Test Files 109 passed (109)`, `Tests 3101 passed (3101)`, `packages/db/test/security` among it. The counts of `keep` in tenant-tables.test.ts are 39 and 37, both titles name TAB3.
2. **Other suites.** `pnpm test packages/server-admin/test/restore packages/server-admin/test/export-delete`: 15 files, 145 tests passed. `pnpm test packages/server/test/isolation/{tables,client-role,platform-api,client-functions}.test.ts`: 4 files, 981 tests passed.
3. **`packages/db/test/experiment-policy-tables.test.ts`**, with item 4 129 tests passed, `pnpm test:split` too (129 passed).
   - Each check: the insert names the constraint, then the same row goes into a copy of the table without that constraint, which proves that it breaks only that one. A further case compares the list with the catalog, so no check is without a value.
   - Codes of 80 and 81 characters in all three places; each undo column without the ones it belongs to; the defaults.
   - A second apply of one test is refused, two without a test stand. Each verb of each app role, by the catalog and by running it.
   - `purge_tenant` removes A's applies and leaves B's; a second tenant sees nothing.
   - The deletion of a tenant: `packages/server-admin/test/export-delete/export-delete.test.ts`, "deletes the refused acts of the tenant, with and without a test (TAB3S02a), and no other row" (see Deviations).
4. **`packages/db/test/experiment-policy-functions.test.ts`**: a kind without a row, a family alone, both; A's tenant id with B's test and the reverse; `p_since` on the first day (that day counts); a temporary table of the caller named like each table changes nothing, as both app roles.
5. **No table of TAB1**: a search for `TAB1`, `platform.experiments` and `tenant.experiments` in 4320 to 4322 finds nothing. `pnpm check:migrations`: `migrations ok: 149 migration files`.
6. **Frozen list**: `pnpm contract:record` ran; the completed line is the last line of docs/DECISIONS.md. `pnpm check:frozen`: `frozen ok: 53 frozen files match the manifest`.
7. **Phases**: `node tools/verify.mjs --only typecheck` (42 tasks successful), `--only lint`, `--only check`: exit 0.

Verify: exit 0 in 1746 s

Rights:
- `platform.experiment_kinds`: erp_client none; erp_admin SELECT, INSERT, UPDATE (default privileges of 0001), DELETE taken away.
- `platform.experiment_limit_history`: erp_client none; erp_admin SELECT, INSERT, with UPDATE and DELETE taken away.
- `platform.experiment_applies`: erp_client none; erp_admin SELECT, INSERT, UPDATE, DELETE taken away.
- `platform.experiment_touches`: erp_client none; erp_admin SELECT, INSERT, UPDATE, DELETE, nothing taken away.
- `tenant.experiment_applies`: erp_client and erp_admin SELECT, INSERT, UPDATE (also granted by name), DELETE taken away from both; `tenant_fn.protect` in force.
- `platform_api.experiment_policy(text)` and `platform_api.experiment_touch_counts(uuid, uuid, date)`: all revoked from public, EXECUTE granted by name to erp_client and erp_admin.

Frozen files changed: packages/db/test/contract/platform-api.test.ts (two names added to the list `FUNCTIONS`, nothing else)

Rule 14: nothing generic (tables, rights and two definer functions of this platform), so nothing was searched or copied.

Settled details:
- `updated_at` of `experiment_kinds` has the default now(), which the brief does not state: every `updated_at` of the repository has it, and a lock's row names only its kind. `last_at` of `experiment_touches` has no default: its writer must set it.
- `before` and `after` are not null; "nothing was in use" is the JSON value null.
- The history's `limits` has the same two checks as the list it copies (object, 16 KB).
- No check the brief does not name was added. `rev` and `limits_rev` may be negative as far as the table goes, and the table does not check the length of the codes inside `limits`.
- A null kind given to `experiment_policy` answers the family rows. The rows are ordered by kind, those of the counts by version and code.
- docs/DECISIONS.md has the new heading `## Final build, track TAB3`.

For later steps:
- `experiment_policy(kind)` answers `{ kind, mode, limits, limitsRev, confirmed, rev }[]`; a row with `rev` 0 is returned as it is, so the caller treats it like no row.
- `experiment_touch_counts(tenantId, testId, since)` answers `{ version, code, refused }[]`; `since` is a text `YYYY-MM-DD`, `refused` a number.
- Whoever saves a list checks that each code has 1 to 80 characters. Whoever inserts a touch sets `last_at` and `count`.
- `undo_code` is one column for a refused and for a done undo: a later undo that works overwrites `changed_since`, `undo_refused_at` stays.

Deviations:
- The case "the deletion of a tenant removes its touches" stands in the export-delete test, not in experiment-policy-tables.test.ts: `deleteTenant` is in packages/server-admin, which packages/db may not import. The head of the tables test says where it is.
- `docs/THREAT_MODEL.md`, not named under Owns: the row CF-8, which client-functions.test.ts gives as the reason to admit the two functions, now names them and their test, as earlier tracks did.

Not part of this step's checks: `pnpm test:split packages/db/test/contract` fails four cases of `packages/db/test/contract/sql-isolation.test.ts` by its 5 s time limit. That file does its work once per tenant database: 3.1 to 3.4 s a case on one database, 6.2 to 6.9 s on the two of split. With a limit of 60 s all 5 pass on split. I did not measure it without this step's table, which is one of about a hundred the file walks. Nothing was changed there, and the full verify, which runs on one database, passes.

Skipped: nothing.
