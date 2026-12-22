STATUS: DONE

# TKNWS04 · Feature keys, catalog, items store

## Done when

- `pnpm verify` exits 0. I ran it as a whole (in the background; about 11 minutes):
  `verify: pnpm test ok in 666.9 s` / `verify: ok in 667.1 s`, exit 0;
  `Test Files  898 passed | 17 skipped (915)`, `Tests  32559 passed | 30 skipped (32589)`.
- `pnpm test packages/server/test/knowledge/items.test.ts` gives `Tests  9 passed (9)`,
  `Duration  3.71s`. It covers every case of item 4:
  - each function: `createItem`, `listItems` (display order, category, `includeArchived`, other
    tenant), `updateItem`, `archiveItem` (archive and restore), `pinItem`, `lockActiveItems` and
    `activeItemCount` inside a write transaction;
  - versions and conflicts: `KnowledgeConflictError` on a stale version, and `KnowledgeNotFoundError`
    for an unknown id, an id that is not a UUID, and another tenant's id;
  - the 500 cap: 499 rows seeded in one statement, then two parallel creates, of which exactly one
    wins and the other gets `{ path: 'items', code: 'knowledge_item_limit' }`. A restore past the
    cap is refused and changes nothing;
  - `edited_by` set by a person's update and by an archive of a website fact (the fact is seeded
    with plain SQL in the test). A pin does not set it;
  - audit rows (action, actor, detail) and `knowledge.item.changed` events with `{ id }`. Refused
    input writes no row and no audit.
- `pnpm check` passes: `check ok: layout, pins, licences, imports, db-access, …, feature-keys, …,
  no-crm-code, …, selftest`. I ran it on its own and it also ran inside verify.
- The `knowledge` namespace has the 14 categories, `origin` (3 values), `sourceStatus` (5 values),
  `pageState` (the six states of 3702) and `error` with 32 codes. Those are every code of item 2
  plus the store's five validation codes. I ran `pnpm i18n:test-language`, and the i18n test
  passes (`pnpm test packages/i18n` gives 8 passed, including the namespace list with
  `'knowledge'` and "ar-XB is up to date").
- `docs/DECISIONS.md` has the two lines from the brief, plus one line for the choices below.

## What was built

- `packages/server/src/knowledge/errors.ts`: `KnowledgeNotFoundError` and `KnowledgeConflictError`,
  built like the channel store's errors.
- `packages/server/src/knowledge/items.ts`:
  - It exports `MAX_ACTIVE_ITEMS` (500), `KnowledgeItem`, `listItems`, `readItem`, `createItem`,
    `updateItem`, `archiveItem`, `pinItem`, `lockActiveItems`, `activeItemCount` and
    `KNOWLEDGE_ITEM_CHANGED`.
  - Each change is one `commitChange` on `getTenantDb`, with audit actions
    `knowledge.item.create|update|archive|pin`.
  - Input is checked and refused before the transaction. The cap is counted after
    `lockActiveItems` in `validate`, so a refusal happens before any write.
  - Text goes through `cleanLine`/`cleanText`, with lengths in code points as the table's
    `char_length` checks.
- `packages/server/test/knowledge/support.ts`: `knowledgeTenant()` gives a tenant with both keys
  granted, plus `asMigrator`, `auditOf` and `eventsOf`. It reuses `grantFeatures`, `inChange` and
  `unique` from `test/inbox/support.ts`.

## Deviations

- **Feature keys added at the end of `FEATURES`** (after `tenant_restore`), following the append
  order. Adding a key also needed three wiring changes outside "Owns":
  - `packages/api-contract/test/contract.test.ts` pins the full key list in order. I added the two
    keys and their names to the test title; no check was loosened. This file is not under
    `test/contract/`, so it is not frozen.
  - `packages/server/src/testing.ts` (`TENANT_FEATURES`, plus its comment) and
    `packages/server/test/billing/support.ts` hold the lists of keys that test plans leave out.
    Without `knowledge.*` in those lists, test plans and plan `standard` were given the new keys,
    and `tools/seed/platform.test.ts` failed ("exactly the eight"). The keys now start off there,
    as every later key does. My earlier test runs had already left 28 `knowledge.*` rows in
    `platform.plan_features` of the local `erp_test` database; I deleted them. That was local test
    data only.
- **Five validation codes added to the catalog:** `knowledge_invalid_category`, `_title`,
  `_content`, `_position` and `_flag`. The store answers them, so per item 2 they belong in the
  catalog. They are recorded in `docs/DECISIONS.md`.
- **`readItem(db, id)` added.** The brief does not list it. It is a small read used by the tests
  and the later procedures.
- **`edited_by = coalesce(actor.userId, edited_by)`:** an actor without a user id (staff, system)
  keeps the earlier editor instead of clearing it. A restore counts against the cap like a create.
  Both are recorded in `docs/DECISIONS.md`.

## Rule 14/15 (search and port)

- This step is platform-specific store code (tenant isolation, audit and outbox), so no npm or
  GitHub search was made.
- I ported from the owner's repository (commit `5e75fe36…`):
  `packages/knowledge/src/knowledge/items.ts` and the item parts of `service.ts`. They were adapted
  to `commitChange`, `getTenantDb` and versions. Their Drizzle, `forBusiness`, `recordUserAudit`
  and settings layers were not ported, which is reuse of what already exists (two DECISIONS lines).
  There is a `THIRD_PARTY.md` row for `items.ts`.
- No second store pattern and no text function were added: `byDisplayOrder`, `cleanText`,
  `cleanLine` and `isKnowledgeCategory` come from `@erp/knowledge`.

## UI deferred

- None. This step builds no screen; the knowledge screens come with TKNWS09 and its procedures.

## Skipped

- None. No live check applies.
