STATUS: DONE

# TKNWS03 · Tables 3700–3702

Added the three knowledge tables with their migrations, Drizzle descriptions (`knowledgeSources`,
`knowledgeItems`, `knowledgeCrawlPages`, a `customType` for `tsvector`, `search` declared with
`generatedAlwaysAs`), row factories, `client-role.extras.json` lines and `TENANT_TABLES` entries
(all three `restore`). Also added `packages/db/test/knowledge-tables.test.ts`.

Files:
- `packages/db/migrations/tenant/3700_knowledge_sources.sql`, `3701_knowledge_items.sql`, `3702_knowledge_crawl_pages.sql` (new)
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions)
- `packages/db/test/knowledge-tables.test.ts` (new, 39 cases)
- `packages/db/test/tenant-tables.test.ts` (restore count 40 -> 43), `packages/db/test/tenant/base-tables.test.ts` (generated column counts as "has a default"; see Deviations)
- `docs/DECISIONS.md` (one line at the end)

## Done when

- `pnpm verify` exits 0:
  `verify: pnpm test ok in 631.0 s` / `verify: ok in 631.2 s` / exit 0 (run in the background, whole command).
- `pnpm db:migrate` and `pnpm db:migrate --target test` each apply twice without error; `pnpm check:migrations` passes:
  first run `migrate: applied tenant/3700… 3701… 3702…` on erp_dev and erp_test; second run on each
  `migrate: ok, 0 file(s) applied`; `migrations ok: 96 migration files`.
- `pnpm test packages/db/test/knowledge-tables.test.ts packages/db/test/tenant-tables.test.ts` passes:
  `Test Files  2 passed (2)` / `Tests  46 passed (46)`.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/sql-isolation.test.ts packages/db/test/contract/rls-catalog.test.ts` passes:
  `Test Files  3 passed (3)` / `Tests  32 passed (32)`.
- `pnpm kpi:k1 --gate` (background): `K1: 0 leaks (1509 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0.
- `pnpm kpi:k4 --gate` (background): `K4: 0 failed of 5115 requests (60/s over 85 s; …); target met`, exit 0.

## What the test proves

As `erp_client` in a tenant context, on every tenant database (`tenantDatabases()`): each table
takes its factory row; the defaults of the brief; one refusal (23514) per check (31 cases: kind,
https url, url length, lower-case host, host length both ends, status, error code length,
pages_found, origin, category, title/content/quote/page_url/key lengths, the three halves of the
website check, url_hash length/case/hex, page url length, state, depth both ends, content_hash
hex, error_code length); not-null refusals; every allowed value accepted at its limit (all 14
categories, all states and statuses); each unique index (`host`, `(source_id, key)` where key is not
null, the crawl page primary key) refuses a duplicate in one tenant and accepts the same values in
another tenant; the generated `search` matches a word of the title and of the content, follows a
content update, and refuses a direct write (428C9).

Deviations:
- `packages/db/test/tenant/base-tables.test.ts` (not in Owns, not frozen) compares each Drizzle
  column's "has a default" with `pg_attribute.atthasdef`. PostgreSQL keeps a stored generated
  column's expression in `pg_attrdef`, so `atthasdef` is true, while Drizzle puts it in
  `column.generated`, not `column.default`. This is the first generated column in the Drizzle
  schema. I changed the test to count `default !== undefined || generated !== undefined` as having
  a default, and extended its comment to cover generated columns. The test still compares every
  column, key and check. It did not ask less; it had just never met a generated column.
- `packages/db/test/tenant-tables.test.ts` (not in Owns) counts the `restore` tables. 40 became 43
  because of the three new tables.
- `content_hash` is checked as 64 lower-case hex, like `url_hash`. The brief says "64 hex". This
  choice is recorded in `docs/DECISIONS.md`.
- The brief does not name the check constraints and indexes, so I chose the names
  (`knowledge_<table>_<what>`), following the inbox tables.
- `@erp/db` does not depend on `@erp/knowledge`, so the category list appears in the migration
  check and in the test, with a comment pointing to `KNOWLEDGE_CATEGORIES`. I added no new
  dependency.
- Formatting only: Biome reformatted my new files. Lint warnings that already existed in other
  files were left alone.

Skipped: none (no live account needed).

Rule 14 search: none needed. This step is platform-specific schema work (tenant tables, isolation,
restore manifest), not a generic standard. Nothing was copied, so `THIRD_PARTY.md` gets no row.
Rule 15: the knowledge tables do not exist on main yet. Main has no knowledge table to reuse, so
nothing is duplicated.
Rule 16: no UI in this step; nothing for `autobuild/UI_DEFERRED.md`.

Independent review: this step changes tenant isolation (three new protected tenant tables). It
needs the independent Opus review that the brief's "For the reviewer" section describes. That
reviewer appends the `autobuild/FABLE_OWED.md` row.

Other files changed by commands: `autobuild/kpi.json` and one added line in `docs/KPI_LOG.md`.
Both were written by the KPI measurement.
