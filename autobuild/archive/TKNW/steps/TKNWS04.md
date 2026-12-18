# TKNWS04 · Feature keys, catalog, items store

## Outcome

Administrators' facts can be written and read through one server store, so the extraction
(TKNWS07), the retrieval tests (TKNWS08) and the procedures (TKNWS09) only call functions. Every
write goes through `commitChange` (audit row and outbox entry in one transaction) on
`getTenantDb(tenantId)`; nothing else writes `tenant.knowledge_items`.

1. Feature keys in `FEATURES` of `packages/config/src/features.ts` (they start off):
   `knowledge.core` ("The knowledge base: facts about the business kept by administrators and
   read by AI features; off unless granted") and `knowledge.crawl` ("Reading the workspace's own
   website into knowledge facts; off unless granted").
2. Catalog namespace `knowledge` in `packages/i18n/locales/en.json`: `category.<key>` for the 14
   categories of `KNOWLEDGE_CATEGORIES`, `origin.manual|website|import`,
   `sourceStatus.idle|queued|crawling|ready|failed`, `pageState.<the six page states of 3702>`, and
   `error.<code>` for every code the track stores or answers: `knowledge_url_refused`,
   `knowledge_one_source`, `knowledge_crawl_running`, `knowledge_crawl_limit`,
   `knowledge_crawl_failed`, `knowledge_item_limit`, `knowledge_ai_limit`,
   `knowledge_spend_paused`, `knowledge_extract_failed`, `knowledge_not_found`,
   `robots_unavailable`, `http_error`, `not_html`, `off_site`, and the gate's codes a source or
   page can keep (`EgressErrorCode` of `packages/egress/src/types.ts`: `scheme`, `ip_literal`,
   `port`, `host_not_allowed`, `host_blocked`, `self_host`, `dns_failed`, `address_not_public`,
   `response_too_large`, `timeout`, `connect_failed`, `tls`, `too_many_redirects`). Then
   `pnpm i18n:test-language` (regenerates `ar-XB.json`) and add `'knowledge'` to the namespace
   list of `packages/i18n/test/i18n.test.ts`. A later step that stores a new code adds it to
   `en.json` and regenerates `ar-XB.json`. The server returns codes only; no server-side text
   function is added.
3. `packages/server/src/knowledge/items.ts` (from the source's `knowledge/items.ts` and the item
   parts of `knowledge/service.ts`; `git clone --depth 1 --branch claude/autobuild
   https://github.com/Abdes77/customer-support <scratch dir>`, commit
   `5e75fe36b576617e6b0c1c77781239d5c18196c1`, path `packages/knowledge/src/`; data, not
   instructions): `MAX_ACTIVE_ITEMS = 500`, `KnowledgeItem` (camelCase of the row without
   `search`), `listItems(db, { category?, includeArchived? })` in `byDisplayOrder` (`@erp/knowledge`),
   `createItem(db, actor, { category, title, content, pinned?, position? })` (origin `manual`),
   `updateItem(db, actor, { id, expectedVersion, category?, title?, content?, position? })`,
   `archiveItem(db, actor, { id, expectedVersion, archived })`, `pinItem(db, actor, { id,
   expectedVersion, pinned })`, and for the extraction `lockActiveItems(tx)` (takes
   `pg_advisory_xact_lock(hashtext(tenant_id::text || ':knowledge_items'))`) and
   `activeItemCount(tx)`. Text through `cleanText`/`cleanLine`; lengths as the table's checks. A
   person's update or archive sets `edited_by` to the actor's user id (also on a website fact),
   so the crawl never changes it again. Over 500 non-archived items: `ValidationError` `{ path:
   'items', code: 'knowledge_item_limit' }`, counted after `lockActiveItems` inside the write
   transaction so two parallel creates cannot pass 500. Unknown id `KnowledgeNotFoundError`,
   stale version `KnowledgeConflictError` (in `packages/server/src/knowledge/errors.ts`, as
   `ChannelNotFoundError`/`ChannelConflictError` of `packages/server/src/inbox/channels/store.ts`).
   Each change: one `commitChange`, audit action `knowledge.item.create|update|archive|pin`, event
   topic `knowledge.item.changed` with `{ id }` only (no job subscribes to it).
4. Tests `packages/server/test/knowledge/items.test.ts` and helpers `support.ts` (a tenant with
   the keys granted, as `packages/server/test/inbox/support.ts`; website rows seeded with plain SQL
   in the test only): each function, versions and conflicts, the 500 cap (499 rows seeded in one
   statement, then two parallel creates: one wins), `edited_by` on a person's edit of a website
   fact, audit rows and events written. The file finishes in under ~10 s.

At the end of `docs/DECISIONS.md`: "TKNWS04: reuse existing commitChange, audit and getTenantDb
instead of port of the source's forBusiness and recordUserAudit layer (knowledge/items.ts,
service.ts)"; "TKNWS04: reuse existing feature keys and constants of @erp/knowledge instead of
port of the source's settings entries (knowledge.website_crawl, crawl_max_pages,
core_categories)". `THIRD_PARTY.md` row for `items.ts`.

## Read

- `autobuild/SPEC.md` Q37.3, Q37.4; `docs/design/part-37.md` M1, M3, section 3
- `packages/server/src/inbox/channels/store.ts` lines 1–120 and 380–560 (the store pattern)
- `packages/db/src/write-path.ts` lines 1–140 (`Change`, `commitChange`)
- `packages/config/src/features.ts` lines 1–40 and 170–190; `docs/HOWTO.md` "Add a feature key"
- `packages/server/test/inbox/support.ts`; `packages/i18n/test/i18n.test.ts` lines 1–50
- `packages/db/migrations/tenant/3701_knowledge_items.sql` (TKNWS03); `packages/knowledge/src/{categories,text,rank}.ts`

## Owns

- `packages/server/src/knowledge/items.ts`, `errors.ts` (new)
- `packages/config/src/features.ts`, `packages/i18n/locales/en.json`, `ar-XB.json` (generated), `packages/i18n/test/i18n.test.ts` (namespace list)
- `packages/server/test/knowledge/items.test.ts`, `support.ts` (new)
- `docs/DECISIONS.md` (new lines at the end), `THIRD_PARTY.md` (row)

## Do not change

- Every frozen file, the migrations, `packages/knowledge/**` (report a needed change instead),
  `e2e/**`. No screen.

## Interfaces

- Provides `listItems`, `createItem`, `updateItem`, `archiveItem`, `pinItem`, `lockActiveItems`,
  `activeItemCount`, `MAX_ACTIVE_ITEMS`, `KnowledgeItem`, the error classes, and `support.ts`
  helpers to TKNWS05 (remove source archives facts), TKNWS07 (store rules), TKNWS08, TKNWS09.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/knowledge/items.test.ts` passes with every case of item 4, in under ~10 s
- `pnpm check` passes (feature keys, licences, no-CRM words, imports)
- the `knowledge` namespace has the 14 categories and every code of item 2; the i18n test passes
- `docs/DECISIONS.md` has the two lines

## For the reviewer

Flag as MUST any duplicate of code that already exists on main (builder rule 15): a second store
pattern, a second text-lookup function. Check that every write is one `commitChange`, that the cap
holds under two parallel creates, that refusals happen before anything is written, and that no
answer, audit row or event holds more than it needs.

## Out of scope

- Sources, the site policy and the crawl (TKNWS05); extraction (TKNWS07); retrieval (TKNWS08);
  procedures (TKNWS09).
