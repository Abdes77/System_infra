STATUS: DONE

# TUI17S02a: fields by key, a mounted block for tests, a cache listener

## What exists now

- `packages/blocks/src/inbox/keyed-type.ts`: `keyedType(recordTypes, typeKey, required, optional)` gives `{ type, typeId, field(key), missing }` or `null`; `REQUIRED_FIELD_KEYS` holds the required keys of spec D7. Both exported from `@erp/blocks`.
- `packages/runtime/src/data/cache.ts`: `onRuntimeCacheCleared(listener)` returns the way to take it back; fired by `clearRuntimeCache()` only. `clearClient` is unchanged. Exported from `data/index.ts`.
- `packages/runtime/test/mount-block.tsx`: `mountBlock({ type, settings, slots?, api, features, access?, vars?, on? })` gives `host`, `client`, `events`, `setVars()`, `unmount()`, and also `vars()`, `recordTypes`, `opened` (what `openPage`, `openDrawer`, `openModal` actions asked for). It also exports `templateRecordTypes(access)`, `typeIdOf(key)`, `fieldIdOf(typeKey, fieldKey)` and `i18n`. It works with fake and real timers. It mounts no `<Toaster />`: a later test that asserts a toast renders its own.

## Done when

1. `pnpm test packages/blocks/test/inbox/keyed-type.test.ts packages/runtime/test/data packages/runtime/test/mount-block.test.tsx`

       Test Files  15 passed (15)
            Tests  119 passed (119)

   - Missing type, hidden field, missing required key: `keyed-type.test.ts`. It also checks every required key against the types of `templates/crm`.
   - Listener fires on `clearRuntimeCache`, not on a new `permissionsVersion` (while the client's data is dropped), and not after it was taken back: `data/cache-cleared.test.tsx`.
   - `mount-block.test.tsx` mounts the block `text`; with `button` and `list` it proves events, `on`, `vars`, `setVars()`, the real data layer and `access`.

2. `node tools/verify.mjs --only typecheck`: `Tasks: 43 successful, 43 total`, `verify: ok`, exit 0.
3. `node tools/verify.mjs --only lint`: `verify: pnpm lint ok`, exit 0 (the 93 warnings and 44 infos are not from the files of this step: `biome check` on those 8 files reports nothing).
4. `node tools/verify.mjs --only check`: `selftest ok: 227 fixtures of 37 checks`, `check ok: ...`, exit 0.

The full `pnpm verify` was not run, as the brief says (the next full run is in S02b). The database already answered with nothing missing (checked read-only first), so the `ensure` step before each phase changed nothing.

## Existing code (rule 14)

No search: the three tools are glue over the platform's own contracts (record types, runtime cache, blocks), not a generic standard. The helper reuses `BlockBoundary`, `loadBlock`, `registerStandardBlocks`, `RuntimeDataProvider` and `createActionRunner`. No dependency added, no file copied.

## Deviations:

- `field(key)` answers only the keys named in `required` or `optional`, so a block states what it reads (this gives `optional` its meaning). In `docs/DECISIONS.md`.
- The lists of required keys are exported as one constant, `REQUIRED_FIELD_KEYS`, keyed by type key; the brief gave no name.
- A listener that throws is logged with `console.warn` and the others still run.
- `mountBlock`: `on` is the block node's event-to-action map; `features` replace those `api.me.get` answers; `access` is keyed by record type key (`false` hides the type; `hide` and `readonly` take field keys; `read`, `create`, `update`, `delete`, `export` are `ResolvedAccess`). A key the template does not have throws.
- No screen: the brief's three tools have none.

## Skipped:

None.
