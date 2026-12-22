# TADA: names in `main` for the free steps, checked on 22 December 2026 (`7cdb2546`)

| Name | Where |
| --- | --- |
| `listItems(db, { category? })` → `{ id, origin, category, title, content, editedBy, … }`, active facts in display order; `createItem`, `archiveItem` | `packages/server/src/knowledge/items.ts` |
| `listSources(db)` → `{ id, url, host, … }`, oldest first; a tenant has one source | `packages/server/src/knowledge/sources.ts` |
| `tenant.knowledge_crawl_pages` (`source_id`, `url`, `state`) | migration `3702` |
| `comparable`, `cleanLine`, `cleanText`, `looksLikeInstruction`, `KNOWLEDGE_CATEGORIES` | `@erp/knowledge` |
| `runtimeReader().get(tenantId)` → `{ features, … }`, cached 30 s per tenant | `packages/server/src/middleware/tenant-state.ts` |
| `tenant.file_objects` (`status`, `content_type`, `size`, `deleted_at`); `objectStore()?.readRange({ tenantId, fileId, from, to })` | `packages/server/src/adapters/object-store.ts` |
| `imageDimensionsFromData(bytes)` → `{ width, height, type }` or undefined, raw size without orientation | `image-dimensions` (in `packages/server`) |
| `commitChange(db, change)`, `Actor` `{ userId, staffId, requestId }`; `newId()` | `@erp/db`, `@erp/db/id` |
| `knowledgeTenant` (a tenant with the knowledge keys), `createTestTenant`, `purgeTenant`, `withConn` | `packages/server/test/knowledge/support.ts`, `@erp/db/testing` |
| `listEntities(db)`, `defaultEntity(db)` → `{ name, legalName, country, address: { line1, postalCode, city, region } }`; `ensureDefaultEntity(db, actor, { name })` makes the row; a test then sets legal name, country and address with an update of `tenant.legal_entities` as the migrator | `@erp/records/entities`, `packages/records/src/store/entities.ts` |
