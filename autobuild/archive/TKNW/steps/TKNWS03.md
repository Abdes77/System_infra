# TKNWS03 · Tables 3700–3702

## Outcome

The knowledge base has its three tenant tables, so every later step writes against a fixed schema
(design part 37 section 3, M3: facts are module rows, not records). Additive migrations in
`packages/db/migrations/tenant/`, no foreign key, primary key starting with `tenant_id`, each
ending with `select tenant_fn.protect('tenant.<name>');` (shape of `3601_inbox_channels.sql`):

`3700_knowledge_sources.sql` — `tenant.knowledge_sources`: `tenant_id uuid`, `id uuid`, `kind text
not null default 'website'` (check `kind in ('website')`), `url text not null` (the start page,
`https:`; length 1–300), `host text not null` (lower case, as entered; length 1–253), `status text
not null default 'idle'` (check in `'idle','queued','crawling','ready','failed'`),
`crawl_started_at timestamptz`, `last_crawl_at timestamptz`, `last_error_code text` (≤ 64),
`pages_found int not null default 0` (≥ 0), `version int not null default 1`, `created_at`,
`updated_at` (`timestamptz not null default now()`), `created_by uuid`, `updated_by uuid`;
primary key `(tenant_id, id)`; unique index `(tenant_id, host)`.

`3701_knowledge_items.sql` — `tenant.knowledge_items`: `tenant_id`, `id`, `source_id uuid` (null
for manual and import facts), `origin text not null` (check in `'manual','website','import'`),
`category text not null` (check in `'services','service_area','hours','licenses','warranties',
'financing','team','brands','reviews','differentiators','pricing','policies','faq','other'`, the
`KNOWLEDGE_CATEGORIES` of `@erp/knowledge`), `title text not null` (1–200), `content text not null` (1–4000), `quote text`
(≤ 500), `page_url text` (≤ 300), `key text` (the stable key of a website fact, ≤ 160), `pinned
boolean not null default false`, `archived_at timestamptz`, `edited_by uuid` (set when a person
edits or archives the fact; a crawl never changes such a fact), `position int not null default 0`,
`search tsvector generated always as (to_tsvector('simple', title || ' ' || content)) stored`,
`version`, `created_at`, `updated_at`, `created_by`, `updated_by`; primary key `(tenant_id, id)`;
check `origin <> 'website' or (source_id is not null and quote is not null and key is not null)`;
`create index knowledge_items_search_idx on tenant.knowledge_items using gin (search)`; index
`(tenant_id, category, position) where archived_at is null`; unique index `(tenant_id, source_id,
key) where key is not null`. The cap of 500 active facts is enforced in code (TKNWS04), not here.

`3702_knowledge_crawl_pages.sql` — `tenant.knowledge_crawl_pages`: `tenant_id`, `source_id uuid not
null`, `url_hash text not null` (64 lower-case hex: sha256 of `pageKey(url)`), `url text not
null` (1–300), `state text not null default 'queued'` (check in
`'queued','read','unchanged','disallowed','off_site','failed'`), `depth smallint not null default
0` (0–3), `fetched_at timestamptz`, `content_hash text` (64 hex; the hash of the page text last read:
the crawl compares a fresh hash with it and treats a different or null one as changed; the
extraction (TKNWS07) clears it when the facts of that text could not be stored, so the next crawl
reads it again), `error_code text` (≤ 64; a crawl code such as `http_error`, or an extraction
code such as `knowledge_extract_failed`: extraction problems are kept on the page, never on the
source); primary key `(tenant_id, source_id, url_hash)`; index `(tenant_id,
source_id, state)`. Exactly design 3's columns.

Each table also gets, in the same change ("Add a tenant table" of `docs/HOWTO.md`): its Drizzle
description in `packages/db/src/schema/tenant.ts` (a `customType` for `tsvector`, the column
`generatedAlwaysAs`), its row factory in `packages/db/test/tenant-rows.ts`, its
`"SELECT, INSERT, UPDATE, DELETE on tenant.knowledge_<name>"` line in
`packages/db/test/client-role.extras.json`, and its entry in `TENANT_TABLES` of
`packages/db/src/tenant-tables.ts` (all three `restore`: configuration and data of the tenant, and
the crawl's frontier derived from them). Write `packages/db/test/knowledge-tables.test.ts` after
`packages/db/test/inbox-tables.test.ts`: as `erp_client` inside a tenant context each table takes
its factory row, every check refuses a bad value (one case per check), each unique index holds per
tenant and not across tenants, the generated `search` matches a word of the title and of the
content (`search @@ to_tsquery('simple', ...)`) and changes when the content changes.

## Read

- `autobuild/SPEC.md` Q37.2; `docs/design/part-37.md` sections 3 and M3
- `docs/HOWTO.md` "Add a migration", "Add a tenant table"
- `packages/db/migrations/tenant/3601_inbox_channels.sql`, `0006_search_index.sql`
- `packages/db/src/schema/tenant.ts` lines 1–40 and 1060–1115 (inbox tables)
- `packages/db/test/tenant-rows.ts` lines 1–30 and 360–420; `packages/db/test/client-role.extras.json`
- `packages/db/src/tenant-tables.ts` lines 1–100; `packages/db/test/inbox-tables.test.ts`

## Owns

- `packages/db/migrations/tenant/3700_knowledge_sources.sql`, `3701_knowledge_items.sql`, `3702_knowledge_crawl_pages.sql`
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions)
- `packages/db/test/knowledge-tables.test.ts` (new); `docs/DECISIONS.md` (new lines at the end)

## Do not change

- Every frozen file (`packages/*/test/contract/**`, `docs/contracts/**`): the frozen isolation
  tests read your factories and must pass unchanged. No migration outside 3700–3709, no edit of
  an applied migration, `e2e/**`.

## Interfaces

- Provides the three tables, their Drizzle descriptions (`knowledgeSources`, `knowledgeItems`,
  `knowledgeCrawlPages`) and the column meanings above to TKNWS04–TKNWS09. `last_error_code` of a
  source holds crawl errors only.

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate` and `pnpm db:migrate --target test` each apply twice without error;
  `pnpm check:migrations` passes
- `pnpm test packages/db/test/knowledge-tables.test.ts packages/db/test/tenant-tables.test.ts` passes
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/sql-isolation.test.ts packages/db/test/contract/rls-catalog.test.ts` passes
- `pnpm kpi:k1 --gate` passes with the three tables covered, and `pnpm kpi:k4 --gate` passes
  (run both in the background)

## For the reviewer (independent review: tenant isolation)

You did not see this work; review it as the independent review the rules require for a change to
tenant isolation (`docs/REQUIREMENTS.md` section 12). This review would have run on Fable; it runs
on Opus at high (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). Check: `tenant_id`
first in every primary key and unique index, `tenant_fn.protect` on each table, no foreign key, no
function or grant beyond the default, checks that match the brief, factories that produce valid
rows, and the restore kinds. Flag as MUST any duplicate of code that already exists on main
(builder rule 15). As your last change before the report, append this row to the table of
`autobuild/FABLE_OWED.md`:
`| TKNW | TKNWS03 | independent review of the knowledge tables 3700–3702 (tenant isolation) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS03.review.md |`

## Out of scope

- Any code that reads or writes the tables (TKNWS04 onwards).
