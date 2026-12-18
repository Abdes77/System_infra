# TSETS04 review (independent, Opus at high)

No changes needed.

## What was checked

- **Tenant data path:** every tenant read and write in `packages/server/src/settings-module/store.ts` goes
  through the `TenantDb` it is given. That is `db.read` for `readTenantValues`, and `commitChange` for set
  and reset. Each statement uses `tx.tenantId` and none takes a tenant id from input. The reader's tenant
  is `db.tenantId`, and the preset comes from `platformApi()` keyed by that id. No raw connection is opened
  and nothing joins platform and tenant schemas. `pnpm check:db-access` passes.
- **Version rule under concurrency:** writes run at READ COMMITTED (`sql.begin('read write')`), so the
  `select ... for update` in `validate` waits for a racing writer and then sees its committed row. The
  `update ... where version = $expected` row count decides the conflict, and a first write is
  `insert ... on conflict (tenant_id, module, key) do nothing`, which matches the table's primary key. A
  lost race is `SettingConflictError`, never a database error or a 500. Tests prove each case:
  - five sets with one `expectedVersion`: exactly one wins
  - five racing first sets with null: exactly one wins
  - concurrent resets: exactly one removes
  - after a reset, an old version and null both conflict, and the tombstone's version can write
  - `expectedVersion` 0, 1.5 or 99 is a conflict
- **No write when unchanged:** `NothingToWrite` is thrown in `validate`, so the transaction rolls back
  and no audit row or event is written. `changed: false` needs the live row at the expected version
  (DECISIONS line).
- **Values kept out of logs and events:**
  - Outbox payload: only `{ module, key, version }`.
  - Sensitive audit detail: `{ module, key, version, changed: true }`.
  - Warn line: tenantId, module, key, layer, reason and codes only.
  - Error messages are fixed strings.
  - Tests assert all of this, including that the logged text holds none of the planted values.
- **Invalid stored values:** `resolve` and `value` go through `resolveModule`, which re-validates every
  row on each call and falls back to the layer below. `view` shows the tenant its own invalid row, marked
  `valid: false`, which is the design of the TSETS02 package so it can be fixed or reset. An invalid row
  can be reset.
- **Reader cache:** rows are cached in closures of one reader. `moduleSettingsFor` keys readers by the
  request context object in a `WeakMap`, so a reader lives only as long as its context and is not shared
  between tenants or contexts. A failed load is forgotten, not cached. Each source is read once per reader
  (tests count it), and results are not memoised. The tenant A/B test passes.
- **Registry:**
  - `registry.ts` and `modules.ts` import only `@erp/settings-registry` and `./modules.ts`.
  - A module registered twice throws.
  - The test seam is exported only from `src/testing.ts`.
  - The server entry exports exactly the names the brief lists.
- **Brief and architecture:** all names and signatures match the brief.
  - Optional `platform` argument: recorded in DECISIONS.
  - `.env.example` `KT1=` line: needed by `check:env-example`.
  - THIRD_PARTY: three rows, licence "owner's own code", commit 5e75fe36…; the reversed concurrency case is
    noted in the change cell.
  - Other: no frozen contract file changed; no UI; no duplicate of an existing settings store on main
    (nothing under `packages/server/src` stored module settings before).
- **Tests:** they assert real behaviour against the test database, and nothing is mocked away. The only
  substitutes are counting wrappers around the real `platformApi()` and `TenantDb.read`.

## Low-severity note (not changed)

- `view()` returns the tenant's raw live row value (`entries[].tenant.value`) by reference to the reader's
  cached row, and that row is not frozen. A caller that mutated that object would change what later calls
  of the same reader see. Each `resolve` re-validates, so an invalid value still cannot reach a caller.
  The impact is limited to one request, and TSETS05 only serialises the view, so I left it alone and note
  it for TSETS05.

## Commands run

- `pnpm test packages/server/test/settings-module`: 3 files, 26 tests passed.
- `KT1=1 pnpm test packages/server/test/settings-module/resolver.test.ts`: 8 tests passed (5 ms bound).
- `pnpm check:db-access`: ok. `pnpm check:imports`: ok.
- `pnpm verify`: `verify: ok in 767.1 s`, exit 0.
- K1 was not run (left to the gate, as the brief says).
- Appended the TSETS04 row to `autobuild/FABLE_OWED.md`, as the brief asks.
