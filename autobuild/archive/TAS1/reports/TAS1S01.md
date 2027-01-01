STATUS: DONE

# TAS1S01 · Tables 4610 and 4611

Built: `tenant.assistant_turns` (4610), the wider `tenant.ai_proposals` (4611), its unique index (4612), the Drizzle definitions, the restore kind, the row factory, the rights list and the tests. No code reads or writes the new table or columns.

## Done when

1. **Both migrations run twice on the local and the test database; `check:migrations` passes.**
   `pnpm db:migrate` on `erp_dev`: the files applied, then `migrate: ok, 0 file(s) applied`. The same with `.env.test` on `erp_test`. `pnpm check:migrations`: `migrations ok: 202 migration files`.
2. **The table test proves each constraint, the defaults, both indexes, the rights and the isolation.**
   `pnpm vitest run packages/db/test/assistant-turns-table.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/tenant/base-tables.test.ts`: `Test Files 3 passed`, `Tests 67 passed`. Each bad row is refused by the name of its check, and one case compares the names with the catalog, so a check without a breaking row fails.
3. **`ai_proposals`**: same file. Old-style rows of all three kinds and five states go in; an action without procedure or without input, and a row with neither conversation nor turn, are refused by name; the same `turn_key` twice in a turn gives 23505, two null keys go in.
4. **`packages/server/test/ai` passes unchanged**: `Test Files 26 passed`, `Tests 753 passed`; `git status` shows nothing under `packages/server`.
   `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3835 cases, 0 failed; tenant tables covered 131 of 131; ...)`. No seed in `world.ts` was needed.
   `pnpm kpi:k4 --gate`: exit 0, `K4: 0 failed of 5108 requests`, with 4610, 4611 and 4612 applied under load while the build before (main at b069e2035d6d) was serving.
5. **The DECISIONS line about the five columns**: `docs/DECISIONS.md`, `## Final build, track TAS1`, first line; it also names `permit_asked_at`.
6. **The commands**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full `pnpm verify`, `.tmp/tas1/verify-TAS1S01.log`: 2367 test files passed and 34 skipped, 96853 tests passed and 63 skipped. This step adds no skipped test.

Verify: exit 0 in 2314 s

## Locks on `ai_proposals`

From PostgreSQL's documented lock levels; not measured with `pg_locks`.

| Statement | Lock |
| --- | --- |
| 4611, first `alter table` (six columns, two `drop not null`) | `ACCESS EXCLUSIVE`; constant default or none, so no row is rewritten |
| 4611, `drop constraint` and `add constraint ... not valid` | `ACCESS EXCLUSIVE`, no reading of rows |
| 4611, `validate constraint` (six) | needs only `SHARE UPDATE EXCLUSIVE`, but the file is one transaction, so the `ACCESS EXCLUSIVE` from above is held until its end and the rows are read under it |
| 4612, `create unique index concurrently` | `SHARE UPDATE EXCLUSIVE`; reads and writes go on |

This is what 3612 and 3723 do. Their comment says that `validate` does not block writes; inside one transaction that is not so, and the comment of 4611 says it as it is. The migrator's `lock_timeout` and retries bound the wait for the lock, not the time the rows are read. 4610 touches no existing table.

Staff: `erp_admin` keeps `select` on `assistant_turns`. I took the right away on `erp_test` and ran `packages/server-admin/test/export-delete/export-delete.test.ts`: 8 of 18 failed, and a read as `erp_admin` gave `permission denied for table assistant_turns`; with the right back: 18 passed. The path that needs it is the export of a tenant, which copies every table of the catalog. In DECISIONS.

Deviations:
- A third migration, `4612_ai_proposals_turn_key_idx.sql`: the unique index on a table with rows must be built concurrently, in a file without a transaction. `docs/DECISIONS.md` has the line. TAS1S14's `Deploy:` line names only 4610 and 4611 and needs 4612 too.
- `packages/db/test/tenant/base-tables.test.ts` is outside "Owns": it lists the tables staff only read, so `assistant_turns` was added to both of its lists. No assertion was loosened.
- Rules of the brief left to the writing code, not to a constraint (in DECISIONS): `text` emptied at the end (TAS1S02c keeps it on a cancelled turn until its end is written), `expires_at` one day after, and `turn_key` null for a failed row.
- Checks beyond the brief's table: the JSON shape of `typed`, `place`, `calls`, `parts`, `permit` and `grounds`, the counters at 0 or more, and the hash as 64 lower-case hex characters. `created_at` and `updated_at` default to `now()`, as in the neighbouring tables.
- After the first local run I added a comment to 4610, which changes its checksum. I dropped this new, empty table and its record in the local databases (`erp_dev`, `erp_test`, `erp_multi_a`, `erp_multi_b`, `erp_moved_tenant`) and applied the file again. Nothing hosted was touched.
- `autobuild/kpi.json` and `docs/KPI_LOG.md` changed through the K1 and K4 measurements.

Skipped: none.

Rule 14: nothing searched for and nothing copied, as the brief says: migrations and definitions on this repository's own patterns.

Reuse: `tenant_fn.protect`, the row factories, `insertSql`, `inTenant` and `countOrCode` of the contract support, and the pattern of `4630_assistant_files.sql` and its test. `ai_proposals` was widened; no second table for proposals.
