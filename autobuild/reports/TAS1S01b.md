STATUS: DONE

# TAS1S01b · Repair of the tables: out of the archive, locks, limits

`tenant.assistant_turns` is `transient` and closed to `erp_admin`; 4610 and 4611 have the limits of the brief; the validation of the checks is `4613_ai_proposals_validate.sql`. No code of the server was changed and nothing writes to the new table or columns yet.

## Done when

1. **Migrations run twice, `check:migrations`, every check validated.**
   `pnpm db:migrate --target dev|test|multi|moved|rehearsal`, each twice: first 4610 to 4613 applied, then `migrate: ok, 0 file(s) applied`. `pnpm check:migrations`: `migrations ok: 203 migration files`. A query of `pg_constraint` in all six databases found 0 checks of the two tables not validated; `assistant-turns-table.test.ts` asserts the same on the test database.
2. **`erp_admin`, the archive, the restore, the counts.**
   `pnpm vitest run` of the six files `packages/db/test/{assistant-turns-table,tenant-tables}.test.ts`, `packages/db/test/tenant/base-tables.test.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts`, `packages/server/test/isolation/tenant-restore.test.ts`, `packages/server-admin/test/restore/swap.test.ts`: `Test Files 6 passed (6)`, `Tests 149 passed (149)`.
   - All four verbs as `erp_admin` answer `42501`.
   - Archive: a marker in `text` and `calls` of a turn is in no entry, nor is the table's name; a control marker in `ai_proposals`, which the archive holds, is found by the same search.
   - Restore: case KR2 of `swap.test.ts` runs a real restore; every live turn, one from before and one from after the snapshot, keeps its key and content.
   - `keep` 64, `transient` 6.
3. **Each constraint has a row that breaks it by name and one at its limit.** `assistant-turns-table.test.ts`. For each of the two tables a case compares the names broken by the bad rows with the catalog, so a check without a breaking row fails. `{"t":{"a":[ids]}}` and `{"t":"x"}` are refused by `assistant_turns_grounds_values`. A `turn_key` without a `turn_id` is refused the first time and the second (`ai_proposals_turn_key_turn`).
4. **The upgrade over rows that exist.** `ERP_SLOW_TESTS=1 pnpm vitest run packages/db/test/assistant-proposals-upgrade.slow.test.ts`: `Tests 3 passed (3)`. 15 rows (three kinds, five states) are the same after 4611 and 4612 and after 4613. After 4611 the 12 checks are open, after 4613 none. While 4613 is open in a transaction, another connection with `lock_timeout` 1 s reads, inserts, updates and locks rows; `pg_locks` shows `ShareUpdateExclusiveLock` and no `AccessExclusiveLock` of it.
5. **The two assertions of TAS1S01's test** are replaced: the restore kind by the archive case (in `export-delete.test.ts`), 0 rows for `erp_admin` by `42501`.
6. **`packages/server/test/ai`**: `Test Files 26 passed (26)`, `Tests 782 passed (782)`, no file of it changed.
   `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3835 cases, 0 failed; tenant tables covered 131 of 131; ...)`.
   `pnpm kpi:k4 --gate`: exit 0, `K4: 0 failed of 5105 requests`, with 4610 to 4613 applied under load while the build of main (b069e2035d6d) was serving.
7. **DECISIONS**: TAS1S01's line on `erp_admin` is marked as replaced, its third line keeps two rules (the one on `expires_at` is a constraint now), and two TAS1S01b lines give the class with its reason and the local repair.
8. **Commands**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full `pnpm verify`, log `.tmp/tas1/verify-TAS1S01b.log`: 2367 test files passed and 34 skipped, 96915 tests passed and 63 skipped. The slow test is not collected by `pnpm verify`; it was run by itself (item 4).

Verify: exit 0 in 2042 s

## Locks

| Statement | Lock on `ai_proposals` | Reads the rows |
| --- | --- | --- |
| 4611, all three `alter table` | `ACCESS EXCLUSIVE` until the end of the file | no |
| 4612, `create unique index concurrently` (unchanged) | `SHARE UPDATE EXCLUSIVE` | yes |
| 4613, `validate constraint` (twelve) | `SHARE UPDATE EXCLUSIVE` | yes |

The locks of 4613 were measured (item 4); those of 4611 and 4612 are PostgreSQL's documented levels. 4610 touches no existing table.

## Names of the new constraints

- `assistant_turns_`: `typed_max`, `typed_size`, `place_size`, `parts_size`, `parts_text`, `permit_size`, `access_digest_check`, `grounds_values`, `yes_pair`, `expires_max`.
- `ai_proposals_`: `procedure_len`, `input_size`, `turn_key_check`, `turn_key_turn`, `depends_on_max`, `action_only`.

PostgreSQL tests the checks of a row in the order of their names. `grounds_values` uses `strict`, which throws on a value that is no object, so its name must sort after `grounds_check`; the comment of 4610 says so.

No limit of the table was changed. I searched the briefs TAS1S02c to TAS1S08 for the columns concerned and found no write that a limit refuses; I did not read those briefs in full.

## Local repair

Repaired: `erp_dev`, `erp_test`, `erp_multi_a`, `erp_multi_b`, `erp_moved_tenant`, and `erp_rehearsal`, which `psql -l` showed beside the five the brief names. All on `localhost`. Before the repair each had 0 rows in `tenant.assistant_turns` and 0 in `tenant.ai_proposals`. For another machine, in each database whose `meta.schema_migrations` holds the old files, as the superuser (`psql -d <name> -f <file>`), then `pnpm db:migrate --target <target>`:

```sql
\set ON_ERROR_STOP on
begin;
do $$ begin
  if exists (select from tenant.assistant_turns) or exists (
    select from tenant.ai_proposals
     where procedure is not null or input is not null or turn_id is not null or depends_on <> '{}'
        or decided_by is not null or turn_key is not null or conversation_id is null
        or message_seq is null or kind = 'action' or state in ('running', 'unknown')
  ) then raise exception 'rows use the new columns: not repaired'; end if;
end $$;
drop table tenant.assistant_turns;
drop index tenant.ai_proposals_turn_key;
alter table tenant.ai_proposals
  drop constraint ai_proposals_kind_check,
  drop constraint ai_proposals_state_check,
  drop constraint ai_proposals_decided_by_check,
  drop constraint ai_proposals_message_check,
  drop constraint ai_proposals_origin_check,
  drop constraint ai_proposals_action_check;
alter table tenant.ai_proposals
  drop column procedure, drop column input, drop column turn_id,
  drop column depends_on, drop column decided_by, drop column turn_key,
  alter column conversation_id set not null,
  alter column message_seq set not null,
  add constraint ai_proposals_kind_check check (kind in ('create', 'update', 'workflow')),
  add constraint ai_proposals_state_check
    check (state in ('proposed', 'confirmed', 'dismissed', 'failed', 'expired'));
delete from meta.schema_migrations where kind = 'tenant' and name in
  ('4610_assistant_turns.sql', '4611_ai_proposals_actions.sql', '4612_ai_proposals_turn_key_idx.sql');
commit;
```

Deviations:
- `packages/server-admin/test/restore/swap.test.ts` is outside "Owns". It is the test that runs a real restore, and it filled and compared only the `keep` tables, so the turns would have dropped out of it with their new class. Its list is now the `keep` tables plus `assistant_turns`; no assertion was loosened.
- In `packages/db/test/tenant/base-tables.test.ts` the table moved from the list staff only read to a list of its own, `ADMIN_NOTHING`; the comparison stays exact.
- The row factory's `created_at` made the case on the defaults of the table useless as it was; that case now leaves `created_at` out and sets an `expires_at` of tomorrow.
- `autobuild/kpi.json` and `docs/KPI_LOG.md` changed through the K1 and K4 measurements.

Skipped: none.

Rule 14: nothing searched for and nothing copied, as the brief says: repairs of our own migrations on this repository's patterns.

Reuse: `TRANSIENT_TABLES` (the export already leaves these tables out), the scratch databases of `packages/db/test/dated/scratch.ts`, the row factories, `insertSql`, and the worlds of the export and swap tests. No second implementation of anything.
