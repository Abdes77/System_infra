# TKNWS03 review · Tables 3700–3702

Independent review of a tenant-isolation change (docs/REQUIREMENTS.md section 12), run on Opus at high.

No changes needed.

What I checked (diff bab81377..5f2905dd):

- Migrations 3700, 3701, 3702: in the track's block, additive, each ends with
  `select tenant_fn.protect('tenant.<name>')`. In erp_test, all three tables have row-level security
  enabled and forced, one policy each, and no foreign key. Their grants (erp_client and erp_admin:
  SELECT/INSERT/UPDATE/DELETE; erp_migrator: owner set) match `tenant.inbox_lead_state`. No extra
  function or grant.
- Keys: every primary key and unique index starts with `tenant_id`: `(tenant_id, id)` twice,
  `(tenant_id, source_id, url_hash)`, `(tenant_id, host)`, `(tenant_id, source_id, key) where key
  is not null`. The GIN `search` index has no `tenant_id`, the same shape as
  `0006_search_index.sql`; RLS still scopes every read.
- Columns, defaults and checks match the brief one for one. The category list equals
  `KNOWLEDGE_CATEGORIES` of `@erp/knowledge`. `search` is generated stored from `title || ' ' ||
  content` with the `simple` configuration. The website check matches the brief. The choice of
  lower-case hex for `content_hash` is recorded in DECISIONS.
- The Drizzle descriptions match the SQL: columns, checks, indexes, and a `generatedAlwaysAs`
  for the generated column. `base-tables.test.ts` now counts a generated column as having a
  default. This is correct: PostgreSQL sets `atthasdef` for a stored generated column. It does
  not loosen the check for any other column.
- Factories: they produce valid rows (unique host per row, a real sha256 `url_hash`), and K1
  covers 68 of 68 tables.
- Restore: all three tables are `restore`. The swap (`3810_restore_stage.sql`) leaves out
  generated columns (`attgenerated = ''`), so restoring `knowledge_items.search` works.
- Rule 15 (no duplicates): main has no other knowledge table and no other `tsvector`
  customType. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- Tests: `knowledge-tables.test.ts` has one 23514 case per check, the not-null cases, the
  accepted limits, each unique index per tenant and across tenants, and the generated `search`
  (title and content words, the update, and that a direct write is refused). The assertions
  are real.
- Frozen contract files: none changed.

Commands run:
- `pnpm verify`: exit 0 ("verify: ok in 647.6 s").
- `pnpm test:contract` on client-role, sql-isolation and rls-catalog: 32 of 32 passed.
- `pnpm check:migrations`: "migrations ok: 96 migration files".

Appended the TKNWS03 row to `autobuild/FABLE_OWED.md`, as the brief asks.
